export const metadata = {
  title: 'TomTom Traffic Map',
  description: 'Next.js + Leaflet + TomTom Traffic',
};

import './globals.css';
import { AuthProvider } from '../components/AuthContext';

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-gray-950 text-gray-100">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}


