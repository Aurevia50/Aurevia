# Encryption key versioning and rotation

The application supports legacy ciphertext and versioned AES-256-GCM
ciphertext for AI credentials, KYC identity details, push subscriptions, TOTP
secrets, and withdrawal destinations. Key material is read only by server-side
code and must be canonical base64 for 32 random bytes.

## Key naming and formats

For each existing key variable, the un-suffixed variable is key version `v1`.
New versions use a suffix, for example `KYC_ENCRYPTION_KEY_V2`. The highest
configured numeric version is used for new encryptions. Keep every older key
configured while any record may still depend on it.

With only the existing key configured, writes retain the original compatible
format. This allows a code-only rollout and rollback without changing stored
records. After a versioned key is configured, new ciphertext identifies the
key version (`aev2.vN` in database fields and `aev2.vN` in TOTP records).
Readers choose that exact key; they never guess or silently try another key.
Legacy AI records and unprefixed database fields are read with `v1`, as are
legacy three-part TOTP values.

The pure `reencrypt*` helpers decrypt and validate a value before producing a
new ciphertext under the active key. They do not update a database record.
There is deliberately no automatic read-time rewrite, migration, or background
batch job.

## Safe rollout procedure

1. Provision and verify a restorable backup of the affected records and the
   currently configured encryption keys. Record the backup and restore test
   owner.
2. Deploy the keyring-capable application while retaining the existing
   un-suffixed keys and not yet configuring any `_V2` values. Verify reads and
   writes for all five data classes. Writes remain in their compatible legacy
   format in this stage.
3. Generate independent, cryptographically random 32-byte replacement keys
   using the approved secret-management process. Configure each replacement
   under its matching `_V2` variable in the production secret manager; never
   place key values in source control, migration files, logs, or chat.
4. Verify the app can decrypt existing `v1` records and can encrypt and decrypt
   new `v2` records. Keep both versions configured. Do not remove the old keys.
5. Before any record rewrite, create and restore-test another backup. Build an
   authorized, rate-limited re-encryption job that uses each corresponding
   pure helper, performs compare-and-swap updates in small transactions, is
   idempotent, logs only record identifiers/counts and errors, and supports a
   dry-run. This repository does not yet include that persistence job.
6. Re-encrypt a small authorized sample, verify decryption and application
   workflows, then continue in bounded batches. Monitor failures and stop
   without overwriting a record that cannot be decrypted.
7. Keep the old keys until a full inventory proves no `v1` ciphertext remains
   and a restore test proves the backup is usable. Only then may an operator
   approve removing old key material.

## Rollback constraints

Before any `_V2` value is enabled, a code rollback can continue using legacy
records. Once `v2` records have been written, the old application release
cannot read them. Retain the new key and keyring-capable code; do not roll back
to a pre-keyring release unless a separately approved rollback procedure has
first re-encrypted all affected `v2` records into the old format and verified
them. Keep both key versions available throughout any rollback or restoration.

No production key has been replaced, no ciphertext has been rewritten, and no
database migration has been run as part of this change.
