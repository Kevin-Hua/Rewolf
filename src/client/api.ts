import { useEffect, useState } from 'react';
import type { ApiData } from '../shared/types';

export interface Load<T> {
  data: T | null;
  fetchedAt: string | null;
  error: string | null;
  loading: boolean;
}

export function useApi<T>(url: string | null): Load<T> {
  const [state, setState] = useState<Load<T>>({ data: null, fetchedAt: null, error: null, loading: false });
  useEffect(() => {
    if (!url) {
      setState({ data: null, fetchedAt: null, error: null, loading: false });
      return;
    }
    const controller = new AbortController();
    setState({ data: null, fetchedAt: null, error: null, loading: true });
    fetch(url, { signal: controller.signal }).then(async response => {
      const body: unknown = await response.json();
      if (!response.ok) {
        const message = typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string'
          ? body.error : `資料讀取失敗（HTTP ${response.status}）。`;
        throw new Error(message);
      }
      if (typeof body !== 'object' || body === null || !('data' in body) || !('fetchedAt' in body)
          || typeof body.fetchedAt !== 'string') throw new Error('資料格式無效。');
      const result = body as ApiData<T>;
      setState({ data: result.data, fetchedAt: result.fetchedAt, error: null, loading: false });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setState({ data: null, fetchedAt: null, error: error instanceof Error ? error.message : '無法讀取資料。', loading: false });
      }
    });
    return () => controller.abort();
  }, [url]);
  return state;
}

export function time(value: string | null): string {
  if (!value) return '未知';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleString('zh-TW', { timeZone: 'Asia/Taipei' });
}
