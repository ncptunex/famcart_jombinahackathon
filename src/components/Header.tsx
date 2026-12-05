export default function Header() {
  return (
    <header className="sticky top-0 z-10 border-b border-sage-light bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sage text-lg text-white" aria-hidden>
            🛒
          </span>
          <span className="text-lg font-semibold text-charcoal">FamCart</span>
        </div>
        <nav className="flex items-center gap-4 text-sm text-charcoal/70">
          <span className="hidden sm:inline">Shared family grocery list</span>
        </nav>
      </div>
    </header>
  );
}
