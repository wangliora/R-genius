import CodeMirror from '@uiw/react-codemirror'
import { StreamLanguage } from '@codemirror/language'
import { r } from '@codemirror/legacy-modes/mode/r'

const extensions = [StreamLanguage.define(r)]

export default function REditor({ label, value, height, onChange }: {
  label: string; value: string; height: string; onChange: (value: string) => void
}) {
  return <CodeMirror aria-label={label} value={value} height={height} onChange={onChange}
    theme="dark" extensions={extensions} basicSetup={{ foldGutter: false }}/>
}
