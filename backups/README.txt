ChameleonUltra v2.3.0 Stock Rollback Backup
==========================================
Stock DFU Package: ultra-dfu-app-v2.3.0-stock.zip
Source: https://github.com/RfidResearchGroup/ChameleonUltra/releases/download/v2.3.0/ultra-dfu-app.zip
SHA-256: c7dac567b8beb28f32ca1f08a63d0899e20f63abd345934c33977ae2f1eee9e3

Note on USB Backup:
nRF52840 over USB CDC cannot dump raw internal flash without an SWD hardware debugger.
Because DFU packages only overwrite the Application partition and leave the Bootloader untouched,
flashing `ultra-dfu-app-v2.3.0-stock.zip` via official Chameleon Ultra GUI or nrfutil
restores the device to stock v2.3.0 cleanly.

Device Detection Status at Backup Time:
No /dev/cu.usbmodem* serial device was enumerated on macOS (new test unit may be asleep or connected via charge-only cable).
