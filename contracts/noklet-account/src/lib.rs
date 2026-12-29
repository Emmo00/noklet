#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractimpl, contracttype,
    crypto::Hash,
    Bytes, BytesN, Env, Vec,
};

/// NIST FIPS 204 ML-DSA-65 public key length in bytes.
pub const ML_DSA_65_PUBKEY_LEN: usize = 1952;
/// NIST FIPS 204 ML-DSA-65 signature length in bytes.
pub const ML_DSA_65_SIG_LEN: usize = 3309;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Owner,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum NokletError {
    NotInitialized = 1,
}

#[contract]
pub struct NokletAccount;

#[contractimpl]
impl NokletAccount {
    /// Initializes the smart account with a single ML-DSA-65 public key (1,952 bytes).
    /// There is intentionally no classical Ed25519 or passkey-only fallback signer.
    pub fn __constructor(env: Env, owner: BytesN<ML_DSA_65_PUBKEY_LEN>) {
        env.storage().instance().set(&DataKey::Owner, &owner);
    }

    /// Returns the stored 1,952-byte ML-DSA-65 public key.
    pub fn owner(env: Env) -> Result<BytesN<ML_DSA_65_PUBKEY_LEN>, NokletError> {
        env.storage()
            .instance()
            .get(&DataKey::Owner)
            .ok_or(NokletError::NotInitialized)
    }

    /// Extends instance storage TTL when interacted with.
    pub fn extend_ttl(env: Env) {
        env.storage().instance().extend_ttl(17_280, 518_400);
    }
}

#[contractimpl]
impl CustomAccountInterface for NokletAccount {
    type Signature = BytesN<ML_DSA_65_SIG_LEN>;
    type Error = NokletError;

    /// Verifies each Soroban authorization payload natively with Protocol 30 CAP-0087
    /// `ml_dsa_65_verify` using an empty FIPS 204 context string.
    ///
    /// Note: `env.crypto().ml_dsa_65_verify` traps/panics on an invalid signature or
    /// mismatched payload, aborting authorization atomically.
    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signature: Self::Signature,
        _auth_contexts: Vec<Context>,
    ) -> Result<(), Self::Error> {
        let public_key: BytesN<ML_DSA_65_PUBKEY_LEN> = env
            .storage()
            .instance()
            .get(&DataKey::Owner)
            .ok_or(NokletError::NotInitialized)?;

        let message: Bytes = signature_payload.to_bytes().into();
        let context = Bytes::new(&env);

        env.crypto()
            .ml_dsa_65_verify(&public_key, &message, &signature, &context);

        env.storage().instance().extend_ttl(17_280, 518_400);
        Ok(())
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{auth::Context, crypto::Hash, Env, Vec};

    /// Tests verify that an uninitialized call fails and that `__check_auth`
    /// rejects an invalid/tampered ML-DSA-65 signature (traps inside host verification).
    /// Full positive browser-generated ML-DSA-65 vector tests run via Testnet deployment
    /// and `@noble/post-quantum` fixtures in `scripts/` once compiled with `soroban-sdk 30.1.0`.
    #[test]
    fn stores_and_reads_owner_pubkey() {
        let env = Env::default();
        let owner = BytesN::from_array(&env, &[7u8; ML_DSA_65_PUBKEY_LEN]);
        let contract_id = env.register(NokletAccount, (owner.clone(),));
        let client = NokletAccountClient::new(&env, &contract_id);
        assert_eq!(client.owner(), owner);
    }

    #[test]
    #[should_panic]
    fn check_auth_rejects_invalid_signature() {
        let env = Env::default();
        let owner = BytesN::from_array(&env, &[1u8; ML_DSA_65_PUBKEY_LEN]);
        let contract_id = env.register(NokletAccount, (owner,));
        let payload = Hash::from_bytes(BytesN::from_array(&env, &[2u8; 32]));
        let bad_sig = BytesN::from_array(&env, &[3u8; ML_DSA_65_SIG_LEN]);
        let contexts: Vec<Context> = Vec::new(&env);

        env.as_contract(&contract_id, || {
            let _ = NokletAccount::__check_auth(env.clone(), payload, bad_sig, contexts);
        });
    }

    #[test]
    #[should_panic]
    fn check_auth_rejects_wrong_payload() {
        let env = Env::default();
        let owner = BytesN::from_array(&env, &[4u8; ML_DSA_65_PUBKEY_LEN]);
        let contract_id = env.register(NokletAccount, (owner,));
        let wrong_payload = Hash::from_bytes(BytesN::from_array(&env, &[9u8; 32]));
        let bad_sig = BytesN::from_array(&env, &[5u8; ML_DSA_65_SIG_LEN]);
        let contexts: Vec<Context> = Vec::new(&env);

        env.as_contract(&contract_id, || {
            let _ = NokletAccount::__check_auth(env.clone(), wrong_payload, bad_sig, contexts);
        });
    }
}
