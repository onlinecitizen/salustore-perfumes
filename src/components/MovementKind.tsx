'use client';

import { Badge } from './ui';
import { useI18n } from './i18n';

const TONES: Record<string, 'plum' | 'gold' | 'green' | 'red' | 'gray' | 'amber'> = {
  opening: 'gray', receipt: 'green', sale: 'plum', void_return: 'amber', adjustment: 'gold', receipt_reversal: 'red',
};

export function MovementKind({ kind }: { kind: string }) {
  const { t } = useI18n();
  return <Badge tone={TONES[kind] ?? 'gray'}>{t(`mv.${kind}`)}</Badge>;
}
