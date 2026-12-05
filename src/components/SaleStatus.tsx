'use client';

import { Badge } from './ui';
import { useI18n } from './i18n';

export function SaleStatus({ status, balance }: { status: string; balance: number }) {
  const { t } = useI18n();
  if (status === 'voided') return <Badge tone="red">{t('sales.voided')}</Badge>;
  if (balance > 0) return <Badge tone="amber">{t('sales.credit')}</Badge>;
  return <Badge tone="green">{t('sales.completed')}</Badge>;
}
