import type { Metadata } from 'next';
import { StoreProvider } from '@/store/provider';
import '@/style.css';
import '@/typography.css';
import '@/login.css';

export const metadata: Metadata = {
  title: 'PPMS | Petrol Pump Management System',
  description: 'PPMS brings your fuel stations, sales, inventory and finances into one clear workspace.',
  icons: { icon: '/brand/favicon.svg' },
};

const themeBootstrap = `try{var t=localStorage.getItem('fuelwise-theme');document.documentElement.dataset.theme=t==='dark'||t==='light'?t:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.style.colorScheme=document.documentElement.dataset.theme}catch{document.documentElement.dataset.theme='light'}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="theme-color" content="#F5F6EF" />
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
      </head>
      <StoreProvider>
        <body>{children}</body>
      </StoreProvider>
    </html>
  );
}