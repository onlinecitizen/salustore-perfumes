'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search, Minus, Plus, Trash2, UserRound, UserPlus, X, ShoppingCart, Pencil, Check } from 'lucide-react';
import { useI18n } from '@/components/i18n';
import { Button, Field, Input, Modal, MoneyInput, Money, cx, useFormat, useToast, EmptyState } from '@/components/ui';
import { rpc, newIdempotencyKey, ClientError } from '@/lib/client';
import { CATEGORIES } from '@/lib/validation';

type PosProduct = { id: string; sku: string; name: string; category: string; volume_ml: number | null; price: number; stock_qty: number; image_asset_id: string | null };
type CartLine = { productId: string; qty: number; unitPrice: number };
type Customer = { id: string; name: string; phone: string | null };
type Method = 'cash' | 'mpesa' | 'tigopesa' | 'airtel' | 'bank';
const METHODS: Method[] = ['cash', 'mpesa', 'tigopesa', 'airtel', 'bank'];

/** Same rounding as the server: half-up on basis points. */
function percentOf(amount: number, bp: number) {
  const num = BigInt(amount) * BigInt(bp);
  const q = num / 10000n;
  return Number(num % 10000n >= 5000n ? q + 1n : q);
}

export function PosClient({ initialProducts, canEditPrice, canDiscount }: { initialProducts: PosProduct[]; canEditPrice: boolean; canDiscount: boolean }) {
  const { t, lang } = useI18n();
  const f = useFormat();
  const toast = useToast();
  const router = useRouter();

  const [products, setProducts] = useState(initialProducts);
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<string>('all');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [discountType, setDiscountType] = useState<'none' | 'amount' | 'percent'>('none');
  const [discountAmount, setDiscountAmount] = useState<number | null>(null);
  const [discountPct, setDiscountPct] = useState('');
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [mode, setMode] = useState<Method | 'credit' | 'split'>('cash');
  const [tendered, setTendered] = useState<number | null>(null);
  const [split, setSplit] = useState<{ method: Method; amount: number | null }[]>([{ method: 'cash', amount: null }, { method: 'mpesa', amount: null }]);
  const [creditPaid, setCreditPaid] = useState<number | null>(null);
  const [creditMethod, setCreditMethod] = useState<Method>('cash');
  const [note, setNote] = useState('');
  const [sheet, setSheet] = useState(false);
  const [custOpen, setCustOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  // One key per cart attempt: retries/double-clicks reuse it, so the server records the sale once.
  const idemKey = useRef(newIdempotencyKey());
  const [desktop, setDesktop] = useState<boolean | null>(null);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const on = () => setDesktop(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => (cat === 'all' || p.category === cat) && (!q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q)));
  }, [products, query, cat]);

  const subtotal = cart.reduce((s, l) => s + l.qty * l.unitPrice, 0);
  const bp = Math.round(Number(discountPct || 0) * 100);
  const discount = discountType === 'amount' ? discountAmount ?? 0 : discountType === 'percent' ? (Number.isFinite(bp) ? percentOf(subtotal, bp) : 0) : 0;
  const discountError = discount > subtotal || bp > 10000 || bp < 0 ? t('err.discountTooLarge') : null;
  const total = Math.max(0, subtotal - discount);
  const itemCount = cart.reduce((s, l) => s + l.qty, 0);

  // ---- payments derived from mode
  let payments: { method: Method; amount: number }[] = [];
  let credit = false;
  let payError: string | null = null;
  let change = 0;
  if (mode === 'split') {
    payments = split.filter((s) => (s.amount ?? 0) > 0).map((s) => ({ method: s.method, amount: s.amount! }));
    const paid = payments.reduce((s, p) => s + p.amount, 0);
    if (paid > total) payError = t('pos.overpaid');
    else if (paid !== total) payError = t('pos.mustPayFull');
  } else if (mode === 'credit') {
    credit = true;
    if ((creditPaid ?? 0) > 0) payments = [{ method: creditMethod, amount: creditPaid! }];
    if ((creditPaid ?? 0) > total) payError = t('pos.overpaid');
    if (!customer) payError = t('pos.creditNeedsCustomer');
  } else if (total > 0) {
    payments = [{ method: mode, amount: total }];
    if (mode === 'cash' && tendered != null) {
      if (tendered < total) payError = t('err.tenderedTooLow');
      else change = tendered - total;
    }
  }
  const paidNow = payments.reduce((s, p) => s + p.amount, 0);
  const canCharge = cart.length > 0 && !discountError && !payError && !pending;

  const add = (p: PosProduct) => {
    if (p.stock_qty <= 0) return;
    setCart((c) => {
      const ex = c.find((l) => l.productId === p.id);
      if (ex) {
        if (ex.qty >= p.stock_qty) {
          toast('error', t('pos.maxStock', { n: p.stock_qty }));
          return c;
        }
        return c.map((l) => (l.productId === p.id ? { ...l, qty: l.qty + 1 } : l));
      }
      return [...c, { productId: p.id, qty: 1, unitPrice: p.price }];
    });
  };
  const setQty = (id: string, qty: number) => {
    const p = byId.get(id);
    if (!p) return;
    if (qty > p.stock_qty) {
      toast('error', t('pos.maxStock', { n: p.stock_qty }));
      qty = p.stock_qty;
    }
    setCart((c) => (qty <= 0 ? c.filter((l) => l.productId !== id) : c.map((l) => (l.productId === id ? { ...l, qty } : l))));
  };

  const reset = () => {
    setCart([]); setDiscountType('none'); setDiscountAmount(null); setDiscountPct(''); setCustomer(null); setMode('cash');
    setTendered(null); setCreditPaid(null); setNote(''); setSheet(false);
    setSplit([{ method: 'cash', amount: null }, { method: 'mpesa', amount: null }]);
    idemKey.current = newIdempotencyKey();
  };

  const charge = async () => {
    if (!canCharge) return;
    setPending(true);
    try {
      const res = await rpc<{ sale: { id: string } }>('sales.checkout', {
        idempotencyKey: idemKey.current,
        customerId: customer?.id ?? null,
        items: cart.map((l) => ({ productId: l.productId, quantity: l.qty, ...(l.unitPrice !== byId.get(l.productId)?.price ? { unitPrice: l.unitPrice } : {}) })),
        discount: discountType === 'none' || discount === 0 ? { type: 'none', value: 0 } : discountType === 'amount' ? { type: 'amount', value: discount } : { type: 'percent', value: bp },
        payments,
        credit,
        cashTendered: mode === 'cash' && tendered != null && total > 0 ? tendered : null,
        note: note.trim() || null,
      }, lang);
      toast('success', t('pos.saleDone'));
      reset();
      router.push(`/receipt/${res.sale.id}`);
    } catch (e) {
      toast('error', e instanceof ClientError ? e.message : t('err.internal'));
      // Stock may have changed: refresh the catalogue.
      rpc<PosProduct[]>('pos.products', undefined, lang).then(setProducts).catch(() => undefined);
      setPending(false);
    }
  };

  // ---------------------------------------------------------------- UI pieces
  const productGrid = (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-plum-400" aria-hidden />
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('pos.searchProducts')} className="h-11 pl-9" aria-label={t('pos.searchProducts')} data-testid="pos-search" />
      </div>
      <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" role="tablist">
        {['all', ...CATEGORIES].map((c) => (
          <button key={c} type="button" role="tab" aria-selected={cat === c} onClick={() => setCat(c)}
            className={cx('shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors', cat === c ? 'bg-plum-800 text-white' : 'bg-white text-plum-700 ring-1 ring-plum-200 hover:bg-plum-50')}>
            {c === 'all' ? t('pos.allCats') : t(`cat.${c}`)}
          </button>
        ))}
      </div>
      {filtered.length === 0 ? (
        <EmptyState title={t('c.noResults')} />
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
          {filtered.map((p) => {
            const inCart = cart.find((l) => l.productId === p.id)?.qty ?? 0;
            const out = p.stock_qty <= 0;
            return (
              <button key={p.id} type="button" disabled={out} onClick={() => add(p)} data-testid="pos-product"
                className={cx('group relative flex min-h-28 flex-col overflow-hidden rounded-xl border bg-white text-left transition-all',
                  out ? 'cursor-not-allowed border-plum-100 opacity-50' : 'border-plum-100 hover:-translate-y-0.5 hover:border-gold-400 hover:shadow-md',
                  inCart > 0 && 'border-gold-500 ring-2 ring-gold-300/60')}>
                {p.image_asset_id ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/assets/${p.image_asset_id}`} alt="" className="h-20 w-full object-cover" loading="lazy" />
                ) : (
                  <div className="h-1.5 w-full bg-gradient-to-r from-plum-200 via-gold-300 to-plum-200" aria-hidden />
                )}
                <div className="flex flex-1 flex-col gap-1 p-2.5">
                  <span className="line-clamp-2 text-sm font-semibold leading-snug text-plum-950">{p.name}</span>
                  <span className="text-[11px] text-plum-500">{p.sku}{p.volume_ml ? ` · ${p.volume_ml}ml` : ''}</span>
                  <span className="mt-auto flex items-end justify-between gap-1">
                    <Money value={p.price} className="text-sm font-bold text-plum-800" />
                    <span className={cx('text-[10px] font-semibold', out ? 'text-red-700' : p.stock_qty <= 3 ? 'text-amber-700' : 'text-plum-500')}>
                      {out ? t('pos.outOfStock') : t('pos.inStock', { n: p.stock_qty })}
                    </span>
                  </span>
                </div>
                {inCart > 0 && <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-full bg-gold-500 text-xs font-bold text-plum-950">{inCart}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  const cartPanel = (
    <div className="flex flex-col gap-4" data-testid="cart">
      {cart.length === 0 ? (
        <EmptyState title={t('pos.emptyCart')} icon={<ShoppingCart className="size-6" />} />
      ) : (
        <ul className="divide-y divide-plum-50">
          {cart.map((l) => {
            const p = byId.get(l.productId);
            if (!p) return null;
            const changed = l.unitPrice !== p.price;
            return (
              <li key={l.productId} className="py-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-plum-950">{p.name}</p>
                    <p className="text-xs text-plum-500">
                      {editing === p.id ? null : (
                        <>
                          {f.money(l.unitPrice)} × {l.qty} · {t('pos.inStock', { n: p.stock_qty })}
                          {changed && <span className="ml-1 text-amber-700">({t('pos.priceChanged', { p: f.money(p.price) })})</span>}
                        </>
                      )}
                    </p>
                  </div>
                  <Money value={l.qty * l.unitPrice} className="text-sm font-semibold" />
                </div>
                {editing === p.id && (
                  <div className="mt-2 flex items-center gap-2">
                    <div className="flex-1"><MoneyInput value={l.unitPrice} onChange={(n) => setCart((c) => c.map((x) => (x.productId === p.id ? { ...x, unitPrice: n ?? 0 } : x)))} aria-label={t('pos.unitPrice')} autoFocus /></div>
                    <Button size="sm" variant="secondary" onClick={() => setEditing(null)} aria-label={t('c.save')}><Check className="size-4" /></Button>
                  </div>
                )}
                <div className="mt-2 flex items-center gap-2">
                  <div className="inline-flex items-center rounded-lg border border-plum-200">
                    <button type="button" className="grid size-9 place-items-center text-plum-700 hover:bg-plum-50" onClick={() => setQty(p.id, l.qty - 1)} aria-label="−"><Minus className="size-4" /></button>
                    <input
                      className="num h-9 w-12 border-x border-plum-200 text-center text-sm font-semibold focus:outline-none"
                      inputMode="numeric" value={l.qty} aria-label={t('c.qty')}
                      onChange={(e) => { const n = parseInt(e.target.value.replace(/\D/g, '') || '0', 10); setQty(p.id, n); }}
                    />
                    <button type="button" className="grid size-9 place-items-center text-plum-700 hover:bg-plum-50 disabled:opacity-40" disabled={l.qty >= p.stock_qty} onClick={() => setQty(p.id, l.qty + 1)} aria-label="+"><Plus className="size-4" /></button>
                  </div>
                  {canEditPrice && editing !== p.id && (
                    <Button size="sm" variant="ghost" onClick={() => setEditing(p.id)}><Pencil className="size-3.5" />{t('c.price')}</Button>
                  )}
                  <Button size="sm" variant="ghost" className="ml-auto text-red-700 hover:bg-red-50" onClick={() => setQty(p.id, 0)} aria-label={t('pos.remove')}><Trash2 className="size-4" /></Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* customer */}
      <div>
        <p className="mb-1.5 text-xs font-semibold text-plum-800">{t('pos.customer')}</p>
        {customer ? (
          <div className="flex items-center gap-2 rounded-lg border border-plum-200 bg-plum-50/50 px-3 py-2">
            <UserRound className="size-4 text-plum-500" />
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{customer.name}{customer.phone && <span className="text-plum-500"> · {customer.phone}</span>}</span>
            <button type="button" onClick={() => setCustomer(null)} className="rounded p-1 text-plum-500 hover:bg-plum-100" aria-label={t('c.clear')}><X className="size-4" /></button>
          </div>
        ) : (
          <Button variant="secondary" className="w-full justify-start" onClick={() => setCustOpen(true)} data-testid="pick-customer">
            <UserRound className="size-4" /> {t('pos.walkIn')} — {t('pos.selectCustomer')}
          </Button>
        )}
      </div>

      {/* discount */}
      {canDiscount && cart.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-semibold text-plum-800">{t('pos.discount')}</p>
          <div className="flex gap-2">
            {(['none', 'amount', 'percent'] as const).map((d) => (
              <button key={d} type="button" onClick={() => setDiscountType(d)} aria-pressed={discountType === d}
                className={cx('flex-1 rounded-lg px-2 py-2 text-xs font-semibold ring-1', discountType === d ? 'bg-plum-800 text-white ring-plum-800' : 'bg-white text-plum-700 ring-plum-200')}>
                {d === 'none' ? t('c.none') : d === 'amount' ? 'TSh' : '%'}
              </button>
            ))}
          </div>
          {discountType === 'amount' && <div className="mt-2"><MoneyInput value={discountAmount} onChange={setDiscountAmount} aria-label={t('pos.discountAmount')} /></div>}
          {discountType === 'percent' && (
            <div className="mt-2">
              <Input inputMode="decimal" value={discountPct} placeholder="0" aria-label={t('pos.discountPercent')}
                onChange={(e) => { if (/^\d{0,3}(\.\d{0,2})?$/.test(e.target.value)) setDiscountPct(e.target.value); }} />
            </div>
          )}
          {discountError && <p className="mt-1 text-xs text-red-700" role="alert">{discountError}</p>}
        </div>
      )}

      {/* totals */}
      <dl className="space-y-1 rounded-xl bg-plum-50/70 p-3 text-sm">
        <div className="flex justify-between"><dt className="text-plum-700">{t('pos.subtotal')} <span className="text-plum-500">({t('pos.items', { n: itemCount })})</span></dt><dd><Money value={subtotal} /></dd></div>
        {discount > 0 && <div className="flex justify-between text-plum-700"><dt>{t('pos.discount')}</dt><dd><Money value={-discount} /></dd></div>}
        <div className="flex items-baseline justify-between border-t border-plum-200 pt-2"><dt className="font-semibold text-plum-950">{t('pos.total')}</dt><dd><Money value={total} className="font-display text-2xl font-semibold text-plum-950" /></dd></div>
      </dl>

      {/* payment */}
      {cart.length > 0 && total > 0 && (
        <div>
          <p className="mb-1.5 text-xs font-semibold text-plum-800">{t('pos.payment')}</p>
          <div className="grid grid-cols-3 gap-2">
            {[...METHODS, 'credit' as const].map((m) => (
              <button key={m} type="button" onClick={() => setMode(m)} aria-pressed={mode === m} data-testid={`pay-${m}`}
                className={cx('rounded-lg px-1 py-2 text-xs font-semibold ring-1 transition-colors', mode === m ? 'bg-gold-500 text-plum-950 ring-gold-500' : 'bg-white text-plum-700 ring-plum-200 hover:bg-plum-50')}>
                {t(`pay.${m}`)}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => setMode(mode === 'split' ? 'cash' : 'split')} className={cx('mt-2 text-xs font-semibold underline-offset-2 hover:underline', mode === 'split' ? 'text-gold-700' : 'text-plum-600')}>
            {t('pos.splitAdd')}
          </button>

          {mode === 'cash' && (
            <div className="mt-3 grid grid-cols-2 items-end gap-2">
              <Field label={t('pos.cashTendered')} htmlFor="tendered"><MoneyInput id="tendered" value={tendered} onChange={setTendered} placeholder={f.num(total)} data-testid="tendered" /></Field>
              <div className="rounded-lg bg-emerald-50 px-3 py-2 text-sm">
                <p className="text-xs text-emerald-800">{t('pos.change')}</p>
                <Money value={change} className="font-semibold text-emerald-900" />
              </div>
            </div>
          )}

          {mode === 'split' && (
            <div className="mt-3 flex flex-col gap-2">
              {split.map((s, i) => (
                <div key={i} className="flex gap-2">
                  <select value={s.method} onChange={(e) => setSplit(split.map((x, j) => (j === i ? { ...x, method: e.target.value as Method } : x)))}
                    className="h-10 rounded-lg border border-plum-200 bg-white px-2 text-sm" aria-label={t('pos.payment')}>
                    {METHODS.map((m) => <option key={m} value={m}>{t(`pay.${m}`)}</option>)}
                  </select>
                  <div className="flex-1"><MoneyInput value={s.amount} onChange={(n) => setSplit(split.map((x, j) => (j === i ? { ...x, amount: n } : x)))} aria-label={t('c.amount')} /></div>
                  {split.length > 1 && <Button variant="ghost" size="sm" className="h-10" onClick={() => setSplit(split.filter((_, j) => j !== i))} aria-label={t('pos.remove')}><X className="size-4" /></Button>}
                </div>
              ))}
              {split.length < 5 && <Button variant="secondary" size="sm" onClick={() => setSplit([...split, { method: 'bank', amount: null }])}><Plus className="size-3.5" />{t('c.add')}</Button>}
              <p className="text-xs text-plum-700">{t('pos.remaining')}: <Money value={total - paidNow} className="font-semibold" /></p>
            </div>
          )}

          {mode === 'credit' && (
            <div className="mt-3 flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-2">
                <Field label={t('pos.paidNow')} htmlFor="credit-paid"><MoneyInput id="credit-paid" value={creditPaid} onChange={setCreditPaid} /></Field>
                <Field label={t('pos.payment')} htmlFor="credit-method">
                  <select id="credit-method" value={creditMethod} onChange={(e) => setCreditMethod(e.target.value as Method)} className="h-10 rounded-lg border border-plum-200 bg-white px-2 text-sm">
                    {METHODS.map((m) => <option key={m} value={m}>{t(`pay.${m}`)}</option>)}
                  </select>
                </Field>
              </div>
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">{t('pos.creditBalance')}: <Money value={Math.max(0, total - paidNow)} className="font-semibold" /></p>
            </div>
          )}
          {payError && <p className="mt-2 text-xs text-red-700" role="alert">{payError}</p>}
        </div>
      )}

      {cart.length > 0 && (
        <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('pos.noteOptional')} maxLength={300} aria-label={t('pos.noteOptional')} />
      )}

      <Button variant="primary" size="lg" className="w-full" disabled={!canCharge} loading={pending} onClick={charge} data-testid="charge">
        {pending ? t('pos.processing') : <>{t('pos.charge')} · {f.money(total)}</>}
      </Button>
    </div>
  );

  return (
    <div className="animate-in">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        {productGrid}
        {desktop && <aside>
          <div className="sticky top-20 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-2xl border border-plum-100 bg-white p-4 shadow-sm">
            <h2 className="mb-2 flex items-center gap-2 font-display text-lg font-semibold"><ShoppingCart className="size-5 text-gold-600" />{t('pos.cart')}</h2>
            {cartPanel}
          </div>
        </aside>}
      </div>

      {/* Mobile: sticky checkout bar + bottom sheet */}
      {desktop === false && <>
      <div className="h-20" aria-hidden />
      <div className="no-print fixed inset-x-0 bottom-0 z-20 border-t border-plum-100 bg-white/95 p-3 backdrop-blur">
        <Button size="lg" className="w-full" onClick={() => setSheet(true)} data-testid="open-cart">
          <ShoppingCart className="size-5" /> {t('pos.review')} · {t('pos.items', { n: itemCount })} · {f.money(total)}
        </Button>
      </div>
      <Modal open={sheet} onClose={() => setSheet(false)} title={t('pos.cart')}>
        {cartPanel}
      </Modal>
      </>}

      <CustomerPicker open={custOpen} onClose={() => setCustOpen(false)} onPick={(c) => { setCustomer(c); setCustOpen(false); }} />
    </div>
  );
}

function CustomerPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (c: Customer) => void }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [results, setResults] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const h = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await rpc<Customer[]>('customers.lookup', { q }, lang);
        if (alive) setResults(r);
      } catch {
        /* toast not needed for search */
      } finally {
        if (alive) setLoading(false);
      }
    }, 200);
    return () => { alive = false; clearTimeout(h); };
  }, [q, open, lang]);

  const create = async () => {
    setSaving(true);
    try {
      const c = await rpc<Customer>('customers.create', { name, phone: phone || null }, lang);
      onPick(c);
      setCreating(false); setName(''); setPhone('');
    } catch (e) {
      toast('error', e instanceof ClientError ? e.message : t('err.internal'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={creating ? t('pos.newCustomer') : t('pos.selectCustomer')}>
      {creating ? (
        <div className="flex flex-col gap-3">
          <Field label={t('c.name')} htmlFor="nc-name"><Input id="nc-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={100} /></Field>
          <Field label={`${t('c.phone')} (${t('c.optional')})`} htmlFor="nc-phone"><Input id="nc-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="07XX XXX XXX" /></Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreating(false)}>{t('c.back')}</Button>
            <Button onClick={create} loading={saving} disabled={!name.trim()}>{t('c.save')}</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-plum-400" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`${t('c.name')} / ${t('c.phone')}`} className="pl-9" autoFocus aria-label={t('c.search')} />
          </div>
          <ul className="max-h-72 divide-y divide-plum-50 overflow-y-auto rounded-lg border border-plum-100">
            {results.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => onPick(c)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-plum-50">
                  <UserRound className="size-4 text-plum-400" />
                  <span className="font-medium">{c.name}</span>
                  {c.phone && <span className="text-plum-500">{c.phone}</span>}
                </button>
              </li>
            ))}
            {!loading && results.length === 0 && <li className="px-3 py-4 text-center text-sm text-plum-500">{t('c.noResults')}</li>}
            {loading && results.length === 0 && <li className="px-3 py-4 text-center text-sm text-plum-500">{t('c.loading')}</li>}
          </ul>
          <Button variant="secondary" onClick={() => { setCreating(true); setName(q && !/\d/.test(q) ? q : ''); setPhone(/\d/.test(q) ? q : ''); }}>
            <UserPlus className="size-4" /> {t('pos.newCustomer')}
          </Button>
        </div>
      )}
    </Modal>
  );
}
