'use client';

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 px-4 text-center">
      <p className="font-display text-2xl font-semibold text-plum-900">Hitilafu imetokea · Something went wrong</p>
      <p className="text-sm text-plum-700">Hakuna kilichohifadhiwa nusu. · Nothing was partially saved.</p>
      <button onClick={reset} className="rounded-lg bg-plum-800 px-4 py-2 text-sm font-semibold text-white">Jaribu tena · Try again</button>
    </div>
  );
}
