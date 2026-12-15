#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, Address, BytesN, Env, String};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneAttestation {
    pub vault: Address,
    pub contractor: Address,
    pub verifier: Address,
    pub receipt_sha256: BytesN<32>,
    pub git_sha: String,
    pub amount_stroops: i128,
    pub score: u32,
    pub ledger_timestamp: u64,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Attestation(String),
    TotalCount,
}

#[contract]
pub struct OrbitAttestationContract;

#[contractimpl]
impl OrbitAttestationContract {
    /// Record an immutable milestone verification attestation authorized by the AI Verifier Oracle.
    /// Complements OrbitEscrow's L1 CAP-33 + 2-of-3 Multi-Sig + CAP-15 Fee-Bump vault with
    /// queryable Soroban smart-contract provenance for downstream SCF / DeFi composability.
    pub fn record_attestation(
        env: Env,
        escrow_id: String,
        vault: Address,
        contractor: Address,
        verifier: Address,
        receipt_sha256: BytesN<32>,
        git_sha: String,
        amount_stroops: i128,
        score: u32,
    ) -> MilestoneAttestation {
        verifier.require_auth();
        assert!(amount_stroops > 0, "amount must be positive");
        assert!(score <= 100, "score must be <= 100");
        assert!(
            !env.storage().persistent().has(&DataKey::Attestation(escrow_id.clone())),
            "attestation already recorded"
        );

        let record = MilestoneAttestation {
            vault,
            contractor,
            verifier,
            receipt_sha256,
            git_sha,
            amount_stroops,
            score,
            ledger_timestamp: env.ledger().timestamp(),
        };

        env.storage()
            .persistent()
            .set(&DataKey::Attestation(escrow_id), &record);
        let count: u32 = env
            .storage()
            .instance()
            .get(&DataKey::TotalCount)
            .unwrap_or(0);
        env.storage()
            .instance()
            .set(&DataKey::TotalCount, &(count + 1));

        record
    }

    pub fn get_attestation(env: Env, escrow_id: String) -> Option<MilestoneAttestation> {
        env.storage()
            .persistent()
            .get(&DataKey::Attestation(escrow_id))
    }

    pub fn total_attestations(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&DataKey::TotalCount)
            .unwrap_or(0)
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::Address as _;

    #[test]
    fn records_and_queries_immutable_attestation() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(OrbitAttestationContract, ());
        let client = OrbitAttestationContractClient::new(&env, &contract_id);

        let vault = Address::generate(&env);
        let contractor = Address::generate(&env);
        let verifier = Address::generate(&env);
        let receipt = BytesN::from_array(&env, &[0xAB; 32]);
        let escrow_id = String::from_str(&env, "escrow-v33-001");
        let git_sha = String::from_str(&env, "d271e67");

        let saved = client.record_attestation(
            &escrow_id,
            &vault,
            &contractor,
            &verifier,
            &receipt,
            &git_sha,
            &2_500_000_000,
            &97,
        );
        assert_eq!(saved.score, 97);
        assert_eq!(client.total_attestations(), 1);

        let fetched = client.get_attestation(&escrow_id).expect("must exist");
        assert_eq!(fetched.receipt_sha256, receipt);
        assert_eq!(fetched.amount_stroops, 2_500_000_000);
    }
}
