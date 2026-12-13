import MarkdownIt from 'markdown-it'

const markdown = new MarkdownIt({html:false})
markdown.disable('image')

export default function NotePreview({body}:{body:string}) {
  return <div dangerouslySetInnerHTML={{__html:markdown.render(body)}}/>
}
