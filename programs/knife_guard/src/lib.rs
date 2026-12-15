//! Knife Guard: a dip-buy bid held in escrow on devnet. While the bid waits, the
//! keeper can close it in exactly two ways, and the program re-checks the rule
//! for each:
//! - `guard_refund`: the rug rule tripped, so the whole escrow goes back to the
//!   bid owner's USDC account (an account constraint; nobody else can receive it).
//! - `keeper_fill`: the price reached the bid while the guard was clear, so the
//!   escrow goes to the treasury and the fill is recorded at the attested price.
//!   The keeper is trusted for the price and reserve it attests (no oracle);
//!   `evidence_hash` lets anyone re-check them (keeper/src/verify-evidence.ts).
//! The owner can `cancel` at any time.
//!
//! Devnet only. Funds are devnet test USDC. A "fill" is not a real swap
//! (see docs/DECISIONS.md). Deployed as SBPF v3; 9 program tests in
//! tests/knife_guard.test.ts.

use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

// Devnet program id (synced by `anchor keys sync`).
declare_id!("93YfAQJ3RfhCrKofsjHNFYZKbp98AytdyYPXHx7bCGNo");

/// Price scale: prices are USD per token × 10^12 (long-tail tokens are tiny).
pub const PRICE_SCALE: u128 = 1_000_000_000_000;
/// A keeper snapshot older than this (seconds) is rejected.
pub const MAX_SNAPSHOT_AGE_SECS: i64 = 180;

#[program]
pub mod knife_guard {
    use super::*;

    /// One-time setup: who the keeper is, which mint is "USDC", where fills go.
    pub fn initialize(ctx: Context<Initialize>, keeper: Pubkey) -> Result<()> {
        let cfg = &mut ctx.accounts.config;
        cfg.admin = ctx.accounts.admin.key();
        cfg.keeper = keeper;
        cfg.usdc_mint = ctx.accounts.usdc_mint.key();
        cfg.treasury = ctx.accounts.treasury.key();
        cfg.bump = ctx.bumps.config;
        Ok(())
    }

    /// Escrow `usdc_amount` as a guarded dip bid on a mainnet pool.
    pub fn place(ctx: Context<Place>, args: PlaceArgs) -> Result<()> {
        require!(args.usdc_amount > 0, KgError::ZeroAmount);
        require!(args.bid_price > 0, KgError::ZeroPrice);
        require!(args.max_drop_bps > 0 && args.max_drop_bps < 10_000, KgError::BadGuard);
        require!(args.reserve_at_place_usd > args.floor_reserve_usd, KgError::BadGuard);
        require!(args.price_at_place > 0, KgError::ZeroPrice);
        require!(args.min_price_drop_bps < 10_000, KgError::BadGuard);

        let bid = &mut ctx.accounts.bid;
        bid.owner = ctx.accounts.owner.key();
        bid.bid_id = args.bid_id;
        bid.pool = args.pool;
        bid.usdc_amount = args.usdc_amount;
        bid.bid_price = args.bid_price;
        bid.reserve_at_place_usd = args.reserve_at_place_usd;
        bid.floor_reserve_usd = args.floor_reserve_usd;
        bid.max_drop_bps = args.max_drop_bps;
        bid.price_at_place = args.price_at_place;
        bid.min_price_drop_bps = args.min_price_drop_bps;
        bid.status = BidStatus::Open;
        bid.created_ts = Clock::get()?.unix_timestamp;
        bid.bump = ctx.bumps.bid;
        bid.vault_bump = ctx.bumps.vault;

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer {
                    from: ctx.accounts.owner_usdc.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.owner.to_account_info(),
                },
            ),
            args.usdc_amount,
        )?;
        emit!(BidPlaced { bid: bid.key(), owner: bid.owner, pool: bid.pool, usdc_amount: bid.usdc_amount, bid_price: bid.bid_price });
        Ok(())
    }

    /// The owner takes the money back at any time while the bid is open.
    pub fn cancel(ctx: Context<OwnerClose>) -> Result<()> {
        require!(ctx.accounts.bid.status == BidStatus::Open, KgError::NotOpen);
        pay_from_vault(&ctx.accounts.bid, &ctx.accounts.vault, &ctx.accounts.owner_usdc, &ctx.accounts.token_program)?;
        ctx.accounts.bid.status = BidStatus::Cancelled;
        emit!(BidClosed { bid: ctx.accounts.bid.key(), status: BidStatus::Cancelled, evidence_hash: [0u8; 32] });
        Ok(())
    }

    /// Keeper fills the bid at the attested price, only if the price reached
    /// the bid AND the guard is not tripped at fill time (re-checked here).
    pub fn keeper_fill(ctx: Context<KeeperFill>, snap: Snapshot) -> Result<()> {
        let bid = &ctx.accounts.bid;
        require!(bid.status == BidStatus::Open, KgError::NotOpen);
        check_fresh(&snap)?;
        require!(snap.price_now <= bid.bid_price, KgError::PriceNotReached);
        require!(!guard_tripped(bid, snap.reserve_now_usd, snap.price_now), KgError::GuardTripped);

        pay_from_vault(bid, &ctx.accounts.vault, &ctx.accounts.treasury, &ctx.accounts.token_program)?;
        let tokens = (bid.usdc_amount as u128)
            .checked_mul(PRICE_SCALE).ok_or(KgError::MathOverflow)?
            .checked_div(snap.price_now as u128).ok_or(KgError::MathOverflow)?;

        let bid = &mut ctx.accounts.bid;
        bid.status = BidStatus::Filled;
        bid.fill_price = snap.price_now;
        bid.fill_tokens = u64::try_from(tokens).map_err(|_| KgError::MathOverflow)?;
        emit!(BidClosed { bid: bid.key(), status: BidStatus::Filled, evidence_hash: snap.evidence_hash });
        Ok(())
    }

    /// Keeper refunds the owner when the rug rule holds. Refund-only authority:
    /// funds can only go back to the bid owner, and only if the rule is
    /// re-checked true here against the signed snapshot.
    pub fn guard_refund(ctx: Context<GuardRefund>, snap: Snapshot) -> Result<()> {
        let bid = &ctx.accounts.bid;
        require!(bid.status == BidStatus::Open, KgError::NotOpen);
        check_fresh(&snap)?;
        require!(guard_tripped(bid, snap.reserve_now_usd, snap.price_now), KgError::GuardNotTripped);

        pay_from_vault(bid, &ctx.accounts.vault, &ctx.accounts.owner_usdc, &ctx.accounts.token_program)?;
        ctx.accounts.bid.status = BidStatus::Refunded;
        emit!(BidClosed { bid: ctx.accounts.bid.key(), status: BidStatus::Refunded, evidence_hash: snap.evidence_hash });
        Ok(())
    }
}

/// The rug rule (study protocol v3): reserves fell below the floor, OR they
/// dropped more than `max_drop_bps` from the reserve recorded at placement AND
/// the price fell at least `min_price_drop_bps` from the price at placement.
/// `min_price_drop_bps = 0` is the first frozen rule (reserve drop alone).
/// Mirrored in shared/src/guard.ts.
pub fn guard_tripped(bid: &Bid, reserve_now_usd: u64, price_now: u64) -> bool {
    if reserve_now_usd < bid.floor_reserve_usd {
        return true;
    }
    let reserve_lhs = (reserve_now_usd as u128) * 10_000;
    let reserve_rhs = (bid.reserve_at_place_usd as u128) * (10_000u128 - bid.max_drop_bps as u128);
    if reserve_lhs >= reserve_rhs {
        return false;
    }
    if bid.min_price_drop_bps == 0 {
        return true;
    }
    let price_lhs = (price_now as u128) * 10_000;
    let price_rhs = (bid.price_at_place as u128) * (10_000u128 - bid.min_price_drop_bps as u128);
    price_lhs < price_rhs
}

fn check_fresh(snap: &Snapshot) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    require!(snap.observed_ts <= now + 5, KgError::StaleSnapshot);
    require!(now - snap.observed_ts <= MAX_SNAPSHOT_AGE_SECS, KgError::StaleSnapshot);
    Ok(())
}

fn pay_from_vault<'info>(
    bid: &Account<'info, Bid>,
    vault: &Account<'info, TokenAccount>,
    to: &Account<'info, TokenAccount>,
    token_program: &Program<'info, Token>,
) -> Result<()> {
    let owner = bid.owner;
    let id = bid.bid_id.to_le_bytes();
    let seeds: &[&[u8]] = &[b"bid", owner.as_ref(), &id, &[bid.bump]];
    token::transfer(
        CpiContext::new_with_signer(
            token_program.to_account_info(),
            Transfer { from: vault.to_account_info(), to: to.to_account_info(), authority: bid.to_account_info() },
            &[seeds],
        ),
        vault.amount,
    )
}

// ---------- accounts ----------

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub keeper: Pubkey,
    pub usdc_mint: Pubkey,
    pub treasury: Pubkey,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Bid {
    pub owner: Pubkey,
    pub bid_id: u64,
    /// Mainnet pool address (CoinGecko onchain pool id on Solana).
    pub pool: Pubkey,
    pub usdc_amount: u64,
    /// USD per token × PRICE_SCALE.
    pub bid_price: u64,
    /// Whole USD.
    pub reserve_at_place_usd: u64,
    pub floor_reserve_usd: u64,
    pub max_drop_bps: u16,
    /// USD per token × PRICE_SCALE at placement (keeper-attested, as CoinGecko reported it).
    pub price_at_place: u64,
    /// v3 guard: a reserve drop counts only with at least this price drop. 0 = reserve only.
    pub min_price_drop_bps: u16,
    pub status: BidStatus,
    pub created_ts: i64,
    pub fill_price: u64,
    pub fill_tokens: u64,
    pub bump: u8,
    pub vault_bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum BidStatus {
    Open,
    Filled,
    Refunded,
    Cancelled,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct PlaceArgs {
    pub bid_id: u64,
    pub pool: Pubkey,
    pub usdc_amount: u64,
    pub bid_price: u64,
    pub reserve_at_place_usd: u64,
    pub floor_reserve_usd: u64,
    pub max_drop_bps: u16,
    pub price_at_place: u64,
    pub min_price_drop_bps: u16,
}

/// What the keeper attests. `evidence_hash` = sha256 over the hashes of the
/// raw CoinGecko responses plus the attested numbers (shared/src/evidence.ts).
/// The keeper saves those responses in evidence/devnet/ so anyone can re-check.
#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct Snapshot {
    pub price_now: u64,
    pub reserve_now_usd: u64,
    pub observed_ts: i64,
    pub evidence_hash: [u8; 32],
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [b"config"], bump)]
    pub config: Account<'info, Config>,
    pub usdc_mint: Account<'info, Mint>,
    #[account(token::mint = usdc_mint)]
    pub treasury: Account<'info, TokenAccount>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(args: PlaceArgs)]
pub struct Place<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(address = config.usdc_mint)]
    pub usdc_mint: Account<'info, Mint>,
    #[account(
        init, payer = owner, space = 8 + Bid::INIT_SPACE,
        seeds = [b"bid", owner.key().as_ref(), &args.bid_id.to_le_bytes()], bump
    )]
    pub bid: Account<'info, Bid>,
    #[account(
        init, payer = owner, seeds = [b"vault", bid.key().as_ref()], bump,
        token::mint = usdc_mint, token::authority = bid
    )]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint = usdc_mint, token::authority = owner)]
    pub owner_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct OwnerClose<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner, seeds = [b"bid", owner.key().as_ref(), &bid.bid_id.to_le_bytes()], bump = bid.bump)]
    pub bid: Account<'info, Bid>,
    #[account(mut, seeds = [b"vault", bid.key().as_ref()], bump = bid.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint = vault.mint, token::authority = owner)]
    pub owner_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct KeeperFill<'info> {
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(address = config.keeper @ KgError::NotKeeper)]
    pub keeper: Signer<'info>,
    #[account(mut, seeds = [b"bid", bid.owner.as_ref(), &bid.bid_id.to_le_bytes()], bump = bid.bump)]
    pub bid: Account<'info, Bid>,
    #[account(mut, seeds = [b"vault", bid.key().as_ref()], bump = bid.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    #[account(mut, address = config.treasury)]
    pub treasury: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct GuardRefund<'info> {
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(address = config.keeper @ KgError::NotKeeper)]
    pub keeper: Signer<'info>,
    #[account(mut, seeds = [b"bid", bid.owner.as_ref(), &bid.bid_id.to_le_bytes()], bump = bid.bump)]
    pub bid: Account<'info, Bid>,
    #[account(mut, seeds = [b"vault", bid.key().as_ref()], bump = bid.vault_bump)]
    pub vault: Account<'info, TokenAccount>,
    /// Refund-only: must be a USDC account owned by the bid owner.
    #[account(mut, token::mint = config.usdc_mint, token::authority = bid.owner)]
    pub owner_usdc: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

// ---------- events and errors ----------

#[event]
pub struct BidPlaced {
    pub bid: Pubkey,
    pub owner: Pubkey,
    pub pool: Pubkey,
    pub usdc_amount: u64,
    pub bid_price: u64,
}

#[event]
pub struct BidClosed {
    pub bid: Pubkey,
    pub status: BidStatus,
    pub evidence_hash: [u8; 32],
}

#[error_code]
pub enum KgError {
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Bid price must be greater than zero")]
    ZeroPrice,
    #[msg("Guard parameters are invalid")]
    BadGuard,
    #[msg("Bid is not open")]
    NotOpen,
    #[msg("Signer is not the configured keeper")]
    NotKeeper,
    #[msg("Snapshot is stale or from the future")]
    StaleSnapshot,
    #[msg("Price has not reached the bid")]
    PriceNotReached,
    #[msg("Guard is tripped: fill refused")]
    GuardTripped,
    #[msg("Guard is not tripped: refund refused")]
    GuardNotTripped,
    #[msg("Arithmetic overflow")]
    MathOverflow,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bid(reserve_at_place: u64, floor: u64, max_drop_bps: u16, min_price_drop_bps: u16) -> Bid {
        Bid {
            owner: Pubkey::default(),
            bid_id: 0,
            pool: Pubkey::default(),
            usdc_amount: 1,
            bid_price: 1,
            reserve_at_place_usd: reserve_at_place,
            floor_reserve_usd: floor,
            max_drop_bps,
            price_at_place: 1_000_000_000_000,
            min_price_drop_bps,
            status: BidStatus::Open,
            created_ts: 0,
            fill_price: 0,
            fill_tokens: 0,
            bump: 0,
            vault_bump: 0,
        }
    }

    // Same cases as shared/src/guard.test.ts: the two implementations must agree.
    #[test]
    fn guard_rule_matches_typescript() {
        let p = 1_000_000_000_000u64; // $1.00 scaled
        let b = bid(100_000, 20_000, 5_000, 0);
        assert!(!guard_tripped(&b, 95_000, p));
        assert!(guard_tripped(&b, 19_999, p));
        assert!(guard_tripped(&b, 49_999, p));
        assert!(!guard_tripped(&b, 50_000, p));
    }

    #[test]
    fn v3_rule_matches_typescript() {
        let b = bid(100_000, 20_000, 5_000, 1_000);
        // Integer cents of a dollar, scaled by 10^12 / 100 (no float rounding).
        let usd = |cents: u64| cents * 10_000_000_000;
        assert!(!guard_tripped(&b, 30_000, usd(95))); // LP withdrawal, flat price
        assert!(guard_tripped(&b, 30_000, usd(89)));
        assert!(!guard_tripped(&b, 30_000, usd(90))); // exactly 10%
        assert!(guard_tripped(&b, 19_999, usd(150))); // floor
        assert!(!guard_tripped(&b, 90_000, usd(10))); // just a dip
    }
}
