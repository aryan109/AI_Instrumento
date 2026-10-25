import type { Metadata } from 'next';
// fonts bundled with the app (OFL), not fetched from Google: no request leaves this computer (X7)
// plain family names on purpose: the WebGL title/label textures draw with them
import '@fontsource/cinzel/500.css';
import '@fontsource/cinzel/600.css';
import '@fontsource/cinzel/700.css';
import '@fontsource/outfit/300.css';
import '@fontsource/outfit/400.css';
import '@fontsource/outfit/500.css';
import '@fontsource/outfit/600.css';
import '@fontsource/outfit/700.css';
import './globals.css';
import DesktopBridge from '@/components/desktop/DesktopBridge';

export const metadata: Metadata = {
  title: 'AI Instrumento Studio',
  description: 'Turn any MIDI into a cinematic, perfectly synced piano tutorial video.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <DesktopBridge />
        {children}
      </body>
    </html>
  );
}
