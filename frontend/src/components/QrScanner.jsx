import { useEffect, useId, useRef, useState } from 'react'
import { Html5Qrcode } from 'html5-qrcode'

/** Camera QR scanner. Calls onScan(text) once, then stops. */
export default function QrScanner({ onScan }) {
  const id = 'qr-' + useId().replace(/:/g, '')
  const scanner = useRef(null)
  const fired = useRef(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const qr = new Html5Qrcode(id)
    scanner.current = qr
    qr.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 220, height: 220 } },
      (text) => {
        if (fired.current) return
        fired.current = true
        qr.stop().catch(() => {})
        onScan(text)
      },
      () => {},
    ).catch(() => setError('Camera not available. Use the shelter code below.'))
    return () => {
      if (qr.isScanning) qr.stop().catch(() => {})
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div>
      <div id={id} className="qr-reader" />
      {error && <p className="warn small">{error}</p>}
    </div>
  )
}
