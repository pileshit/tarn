# Security & Privacy Policy

## Security Model
Tarn (Norn Lab) is designed to run **100% locally** on your machine or inside your browser's local JavaScript/WebAssembly runtime:
- **Zero telemetry / zero key upload**: Card UIDs, sector dumps, custom dictionaries, detection nonces, and recovered Crypto1 keys never leave your device.
- **No plaintext key storage**: UI dump views mask trailer keys; runtime card style files store only icon, finish, and needs-data flags.
- **Fail-closed local access lock**: Optional password + TOTP MFA protection hashes secrets using `scrypt` (or PBKDF2-HMAC-SHA256) and uses an offline-recoverable Recovery Key flow (`--reset-auth` requires physical host access).

## Responsible Use
This project is intended strictly for authorized RFID/NFC hardware research, personal access-card backup, and legitimate security auditing of systems you own or have explicit permission to test.

## Reporting a Vulnerability
If you discover a security issue in the firmware patches, serial/BLE transport, local HTTP bridge authentication, or WebAssembly solvers, please open a private security advisory in the repository rather than posting exploit details publicly before a fix is available.
