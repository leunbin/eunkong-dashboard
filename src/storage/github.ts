export type GitHubFile = { type: 'file'; path: string; sha: string; content: string; encoding: string }
export type GitHubEntry = { type: 'file' | 'dir'; path: string; name: string; sha: string }

export class GitHubStorage {
  constructor(private readonly accessKey: string) {}
  private async request<T>(path: string, method = 'GET', body?: object): Promise<T> {
    const response = await fetch('/api/storage?' + new URLSearchParams({path}), {
      method, headers: { Authorization: 'Bearer ' + this.accessKey, 'Content-Type': 'application/json' },
      ...(body ? {body: JSON.stringify(body)} : {})
    })
    if (!response.ok) throw new Error('GitHub storage: ' + response.status)
    return response.json() as Promise<T>
  }
  list(path: string) { return this.request<GitHubEntry[]>(path) }
  async read(path: string) {
    const file = await this.request<GitHubFile>(path)
    if (file.type !== 'file' || file.encoding !== 'base64') throw new Error('Unsupported file')
    return { text: new TextDecoder().decode(Uint8Array.from(atob(file.content), c => c.charCodeAt(0))), sha: file.sha }
  }
  async write(path: string, text: string, sha?: string) {
    const bytes = new TextEncoder().encode(text)
    let binary = ''
    for (const byte of bytes) binary += String.fromCharCode(byte)
    return this.request<{content: {sha: string}}>(path, 'PUT', {content: btoa(binary), ...(sha ? {sha} : {})})
  }
  remove(path: string, sha: string) { return this.request(path, 'DELETE', {sha}) }
}
