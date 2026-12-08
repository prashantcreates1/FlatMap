import { useEffect, useState } from 'react';
import { api } from './api.ts';

export function MediaFilename({ id, fallback }: { id?: string | null; fallback: string }) {
  const [record, setRecord] = useState<{ id: string; filename: string | null }>();
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void api<{ filename: string | null }>('/media/' + id + '/info', { signal: controller.signal })
      .then(info => setRecord({ id, filename: info.filename }))
      .catch(() => {});
    return () => controller.abort();
  }, [id]);
  if (!id || record?.id !== id) return null;
  return <small className="media-filename" title={record.filename ?? undefined}>{record.filename ?? fallback}</small>;
}
