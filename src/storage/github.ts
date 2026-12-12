export type RemoteFile = { path: string; sha: string; size: number }
export type Snapshot = { head: string | null; files: RemoteFile[] }
export type Change = { path: string; sha: string | null }

const errors: Record<number, string> = {
  401: 'GitHub에 다시 로그인하세요.',
  403: '비공개 저장소만 연결할 수 있습니다.',
  404: '저장소와 main 브랜치, 서버 토큰의 권한을 확인하세요.',
  409: '저장소가 변경됐습니다. 변경 사항을 다시 확인하세요.',
  413: '파일 또는 저장소가 동기화 한도를 초과했습니다.',
  422: '커밋을 반영하지 못했습니다. 변경 사항과 브랜치 규칙을 확인하세요.',
  429: 'GitHub 요청 한도에 도달했습니다. 잠시 후 다시 시도하세요.',
  503: '서버의 GITHUB_TOKEN 설정을 확인하세요.',
}

async function request<T>(url: string, body?: object): Promise<T> {
  const response = await fetch('/api/' + url, {
    method: body ? 'POST' : 'GET', cache: 'no-store', signal: AbortSignal.timeout(45000),
    headers: { 'X-ProjectDesk': '1', 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {})
  })
  if (!response.ok) throw new Error(errors[response.status] || 'GitHub 연결에 실패했습니다. 네트워크와 서버 설정을 확인하세요.')
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('서버 API가 필요합니다. Vercel 배포 주소에서 연결하세요.')
  return response.json()
}

export const github = {
  session: () => request<{ enabled: boolean; connected: boolean; configured?: boolean }>('auth?action=status'),
  logout: () => request('auth?action=logout', {}),
  initialize: () => request<{ head: string }>('storage?op=initialize', {}),
  index: () => request<Snapshot>('storage?op=index'),
  async download(path: string, ref: string) {
    const file = await request<{ content: string }>('storage?' + new URLSearchParams({ op: 'blob', path, ref }))
    return Uint8Array.from(atob(file.content), c => c.charCodeAt(0))
  },
  async upload(path: string, bytes: Uint8Array) {
    let binary = ''
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
    return request<{ sha: string }>('storage?' + new URLSearchParams({ op: 'blob', path }), { content: btoa(binary) })
  },
  commit: (head: string, changes: Change[]) => request<{ head: string }>('storage?op=commit', { head, changes }),
}
