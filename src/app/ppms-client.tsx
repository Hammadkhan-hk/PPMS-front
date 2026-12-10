'use client';

import dynamic from 'next/dynamic';

const PPMSAppView = dynamic(() => import('@/components/features/PPMSAppView'), {
  ssr: false,
  loading: () => <main aria-busy="true" />,
});

export default function PPMSClient() {
  return <PPMSAppView />;
}