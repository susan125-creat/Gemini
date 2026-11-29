import { Component, type ReactNode } from 'react';

/** Menangkap error tak terduga agar pengguna melihat jalan keluar, bukan layar kosong. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('DUIT KITA error:', error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 text-center">
        <p className="text-[22px] font-extrabold">Ada yang tidak beres</p>
        <p className="mt-2 text-[15px] text-ink-2">Data kalian aman di cloud. Muat ulang halaman untuk melanjutkan.</p>
        <button onClick={() => window.location.reload()} className="mx-auto mt-6 h-12 rounded-2xl bg-brand px-6 font-semibold text-on-brand">Muat ulang</button>
        <p className="mt-6 break-words text-[12px] text-ink-3">{this.state.error.message}</p>
      </div>
    );
  }
}
