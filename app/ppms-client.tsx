'use client';

import dynamic from 'next/dynamic';

const PPMSAppView = dynamic(() => import('../src/views/PPMSAppView'), {
  ssr: false,
  loading: () => <main aria-busy="true" />,
});

export default function PPMSClient() {
  return <PPMSAppView />;
}