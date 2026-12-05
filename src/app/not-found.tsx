import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="flex min-h-[60dvh] flex-col items-center justify-center gap-3 px-4 text-center">
      <p className="font-display text-5xl font-semibold text-plum-800">404</p>
      <p className="text-plum-700">Haikupatikana · Not found</p>
      <Link href="/" className="rounded-lg bg-plum-800 px-4 py-2 text-sm font-semibold text-white">SALUSTORE PERFUMES</Link>
    </div>
  );
}
