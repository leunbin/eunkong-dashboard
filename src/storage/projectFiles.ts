export const projectIndex = 'workspace.project.md'

export function isProjectFile(name: string) {
  return name === projectIndex || /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.project\.md$/.test(name)
}
