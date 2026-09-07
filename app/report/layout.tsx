import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Private report | Team Pulse',
  description: 'Private, threshold-protected Team Pulse results.',
  robots: {
    index: false,
    follow: false,
  },
};

export default function ReportLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
