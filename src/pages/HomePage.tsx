const features = [
  {
    icon: '👨‍👩‍👧‍👦',
    title: 'One shared list',
    text: 'Everyone in the family sees the same grocery list in real time.',
  },
  {
    icon: '🙋',
    title: 'Claim before you buy',
    text: 'Claim an item so nobody else picks it up — no more double-buying milk.',
  },
  {
    icon: '🏷️',
    title: 'Compare prices',
    text: 'Record prices across stores and spot the best deal at a glance.',
  },
];

export default function HomePage() {
  return (
    <div className="space-y-10">
      <section className="rounded-3xl bg-white p-8 text-center shadow-sm sm:p-12">
        <h1 className="text-3xl font-bold tracking-tight text-charcoal sm:text-4xl">
          Shop together, <span className="text-sage-dark">never double-buy</span>
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-charcoal/70">
          FamCart is your family&apos;s shared grocery list. Claim items, mark them purchased,
          and compare prices across stores — all in one place.
        </p>
        <button
          type="button"
          disabled
          className="mt-6 cursor-not-allowed rounded-full bg-sage px-6 py-2.5 font-medium text-white opacity-60"
        >
          Get started (coming in M2)
        </button>
        <p className="mt-3 text-xs text-charcoal/50">
          Placeholder page — verifying that the app renders correctly.
        </p>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        {features.map((feature) => (
          <div key={feature.title} className="rounded-2xl bg-white p-6 shadow-sm">
            <div className="text-2xl" aria-hidden>
              {feature.icon}
            </div>
            <h2 className="mt-3 font-semibold text-charcoal">{feature.title}</h2>
            <p className="mt-1 text-sm text-charcoal/70">{feature.text}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
