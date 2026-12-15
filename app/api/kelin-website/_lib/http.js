import { NextResponse } from 'next/server';

export const runtimeHints = {
  runtime: 'nodejs',
  dynamic: 'force-dynamic',
};

export function jsonOk(data, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export function jsonError(error, status = 500) {
  const message = typeof error === 'string' ? error : error?.message || 'Request failed';
  const code = error?.status || status;
  return NextResponse.json(
    { ok: false, error: message },
    { status: code, headers: { 'Cache-Control': 'no-store' } }
  );
}
