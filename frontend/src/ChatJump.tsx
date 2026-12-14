export default function ChatJump({ open }: { open: () => void }) {
  return <button className="chat-icon chat-jump" aria-label="Go to Chat" title="Go to Chat" onClick={open}>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M13 4h7v7m0-7-9 9m0-9H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-6"/>
    </svg>
  </button>
}
