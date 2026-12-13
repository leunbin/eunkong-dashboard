import { strToU8, zipSync } from 'fflate'
import bridge from './bridge.js?raw'
import worker from './worker.js?raw'

export function downloadExtension() {
  const origin = 'const DASHBOARD_ORIGIN = ' + JSON.stringify(location.origin) + ';\n'
  const manifest = {
    manifest_version: 3,
    name: 'ProjectDesk 리뷰 전송',
    version: '1.0.0',
    permissions: ['scripting'],
    host_permissions: ['https://chatgpt.com/*'],
    background: { service_worker: 'worker.js' },
    content_scripts: [{ matches: [location.protocol + '//' + location.hostname + '/*'], js: ['bridge.js'] }],
  }
  const zip = zipSync({
    'manifest.json': strToU8(JSON.stringify(manifest, null, 2)),
    'bridge.js': strToU8(origin + bridge),
    'worker.js': strToU8(origin + worker),
  })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([new Uint8Array(zip)], { type: 'application/zip' }))
  link.download = 'projectdesk-review.zip'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
