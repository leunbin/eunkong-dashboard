import { parsePullRequest } from '../../storage/reviews'

export function reviewPrompt(input: string, issueUrl?: string, custom?: string) {
  const target = parsePullRequest(input)
  if (!target) return ''
  const { repo, url: pr } = target
  const related = issueUrl?.toLowerCase().startsWith('https://github.com/' + repo.toLowerCase() + '/issues/')
  const criteria = repo.toLowerCase().endsWith('/daily-coding-test')
    ? '문제의 제약 조건을 기준으로 정답 여부, 반례, 시간·공간 복잡도, 경계값과 오버플로, 더 나은 풀이를 검토해 줘.'
    : '버그, 예외 처리, 성능, 가독성과 누락된 테스트를 중심으로 검토해 줘.'
  return [
    '아래 GitHub PR의 최신 변경 사항을 한국어로 코드 리뷰해 줘.',
    pr,
    related && '관련 이슈: ' + issueUrl,
    custom?.trim() || criteria,
    '리뷰 코멘트는 위 PR에만 남겨 줘. 구체적인 문제는 해당 코드 줄에 근거와 개선 예시를 함께 적어 줘.',
    'PR에 접근하거나 댓글을 작성할 수 없으면 그 사실을 알려 주고 채팅으로 답해 줘. 코드를 수정하거나 병합하지 마.',
  ].filter(Boolean).join('\n\n')
}
