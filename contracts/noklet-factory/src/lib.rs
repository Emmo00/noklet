#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, Address, Bytes, BytesN, Env,
};

pub const ML_DSA_65_PUBKEY_LEN: usize = 1952;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    AccountWasmHash,
    Deployed(BytesN<32>),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum FactoryError {
    NotInitialized = 1,
}

#[contract]
pub struct NokletFactory;

#[contractimpl]
impl NokletFactory {
    /// Initializes the factory with the uploaded `noklet-account` Wasm hash.
    pub fn __constructor(env: Env, account_wasm_hash: BytesN<32>) {
        env.storage()
            .instance()
            .set(&DataKey::AccountWasmHash, &account_wasm_hash);
    }

    /// Computes the deterministic Soroban contract address for an ML-DSA-65 public key.
    /// `salt = sha256(owner_pubkey)` so any device holding the synced passkey always
    /// derives the exact same `C...` account address without a database lookup.
    pub fn compute_address(env: Env, owner: BytesN<ML_DSA_65_PUBKEY_LEN>) -> Address {
        let salt = env.crypto().sha256(&Bytes::from(owner));
        env.deployer()
            .with_current_contract(salt.to_bytes())
            .deployed_address()
    }

    /// Returns whether an account for this ML-DSA-65 public key has already been deployed
    /// through this factory.
    pub fn is_deployed(env: Env, owner: BytesN<ML_DSA_65_PUBKEY_LEN>) -> bool {
        let salt = env.crypto().sha256(&Bytes::from(owner)).to_bytes();
        env.storage()
            .persistent()
            .has(&DataKey::Deployed(salt))
    }

    /// Deploys the deterministic `noklet-account` for `owner` if not already deployed,
    /// returning the account `Address` in either case.
    pub fn deploy_account(
        env: Env,
        owner: BytesN<ML_DSA_65_PUBKEY_LEN>,
    ) -> Result<Address, FactoryError> {
        let salt = env.crypto().sha256(&Bytes::from(owner.clone())).to_bytes();
        let deployer = env.deployer().with_current_contract(salt.clone());
        let expected_addr = deployer.deployed_address();

        if env
            .storage()
            .persistent()
            .has(&DataKey::Deployed(salt.clone()))
        {
            return Ok(expected_addr);
        }

        let wasm_hash: BytesN<32> = env
            .storage()
            .instance()
            .get(&DataKey::AccountWasmHash)
            .ok_or(FactoryError::NotInitialized)?;

        let deployed_addr =
            deployer.deploy_contract(soroban_sdk::ContractExecutable::Wasm(wasm_hash), (owner,));
        env.storage()
            .persistent()
            .set(&DataKey::Deployed(salt), &true);
        env.storage().instance().extend_ttl(17_280, 518_400);

        Ok(deployed_addr)
    }

    pub fn account_wasm_hash(env: Env) -> Result<BytesN<32>, FactoryError> {
        env.storage()
            .instance()
            .get(&DataKey::AccountWasmHash)
            .ok_or(FactoryError::NotInitialized)
    }
}
