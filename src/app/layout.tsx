import type { Metadata } from 'next';
import { StoreProvider } from '@/store/provider';
import '@/style.css';
import '@/report.css';
import '@/select.css';
import '@/typography.css';
import '@/login.css';
import '@/motion.css';
import '@/settings.css';
import '@/rtl.css';

export const metadata: Metadata = {
  title: 'PPMS | Petrol Pump Management System',
  description: 'Meter readings, tank stock, cash and credit for petrol pumps.',
  icons: { icon: '/brand/favicon.svg' },
};

const themeBootstrap = `try{var t=localStorage.getItem('fuelwise-theme');document.documentElement.dataset.theme=t==='dark'||t==='light'?t:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.style.colorScheme=document.documentElement.dataset.theme}catch{document.documentElement.dataset.theme='light'}try{var l=localStorage.getItem('ppms-language');if(l==='ur'||l==='sd'){document.documentElement.lang=l;document.documentElement.dir='rtl'}}catch{}`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="theme-color" content="#F5F6EF" />
        <script dangerouslySetInnerHTML={{ __html: themeBootstrap }} />
      </head>
      <body>
        <StoreProvider>{children}</StoreProvider>
      </body>
    </html>
  );
}