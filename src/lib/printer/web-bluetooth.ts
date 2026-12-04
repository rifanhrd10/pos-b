// Common BLE thermal printer service/characteristic UUIDs
export const BT_PRINTER_SERVICE = '000018f0-0000-1000-8000-00805f9b34fb'
export const BT_PRINTER_CHAR = '00002af1-0000-1000-8000-00805f9b34fb'

const EXTRA_BT_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
]

// Safe default BLE GATT payload size (20 bytes works reliably across RPP02N/EPPOS/Zjiang printers)
const CHUNK_SIZE = 20

export class WebBluetoothPrinter {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private device: any = null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private characteristic: any = null

  // Check if Web Bluetooth API is available
  static isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator
  }

  // Open browser dialog to let user pick a Bluetooth device
  async requestDevice(): Promise<boolean> {
    if (!WebBluetoothPrinter.isSupported()) return false
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      this.device = await (navigator as any).bluetooth.requestDevice({
        filters: [{ services: [BT_PRINTER_SERVICE] }],
        optionalServices: EXTRA_BT_SERVICES,
      })
      return true
    } catch {
      return false
    }
  }

  // Connect to GATT server and find writable printer characteristic
  async connect(): Promise<boolean> {
    if (!this.device) return false
    try {
      const server = await this.device.gatt!.connect()

      // Try primary 18f0 / 2af1 first
      try {
        const service = await server.getPrimaryService(BT_PRINTER_SERVICE)
        this.characteristic = await service.getCharacteristic(BT_PRINTER_CHAR)
        return true
      } catch {
        // Fallback: scan available services for any writable characteristic
      }

      const services = await server.getPrimaryServices()
      for (const service of services) {
        const chars = await service.getCharacteristics()
        const writable = chars.find(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (c: any) => c.properties?.writeWithoutResponse || c.properties?.write
        )
        if (writable) {
          this.characteristic = writable
          return true
        }
      }

      return false
    } catch {
      return false
    }
  }

  // Disconnect from GATT server
  async disconnect(): Promise<void> {
    try {
      if (this.device?.gatt?.connected) {
        this.device.gatt.disconnect()
      }
    } catch {
      // Ignore disconnect errors
    } finally {
      this.characteristic = null
      this.device = null
    }
  }

  // True if device is connected and characteristic is available
  isConnected(): boolean {
    return (
      this.device !== null &&
      this.characteristic !== null &&
      (this.device.gatt?.connected ?? false)
    )
  }

  // Write data in 20-byte BLE chunks with buffer pacing so lines never drop
  async print(data: Uint8Array): Promise<boolean> {
    if (!this.characteristic) return false
    try {
      const canWriteWithResponse = Boolean(this.characteristic.properties?.write)
      const canWriteWithoutResponse = Boolean(this.characteristic.properties?.writeWithoutResponse)

      for (let offset = 0; offset < data.length; offset += CHUNK_SIZE) {
        const chunk = data.slice(offset, offset + CHUNK_SIZE)
        if (canWriteWithoutResponse) {
          await this.characteristic.writeValueWithoutResponse(chunk)
        } else if (canWriteWithResponse) {
          await this.characteristic.writeValueWithResponse(chunk)
        } else {
          await this.characteristic.writeValue(chunk)
        }

        if (offset + CHUNK_SIZE < data.length) {
          await new Promise<void>((resolve) => setTimeout(resolve, 25))
        }
      }

      // Let printer finish flushing buffer cleanly
      await new Promise<void>((resolve) => setTimeout(resolve, 800))
      return true
    } catch {
      return false
    }
  }
}
