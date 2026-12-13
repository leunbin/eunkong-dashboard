export const reviewExtensionVersion = '1.1.2'

export function chatAddress(input = '') {
  const match = input.trim().match(/^(https:\/\/chatgpt\.com\/(?:g\/[\w-]+\/)?c\/[\w-]+)\/?(?:[?#].*)?$/)
  return match?.[1] ?? ''
}
