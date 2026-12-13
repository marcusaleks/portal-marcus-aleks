import type { AppProps } from 'next/app'
import Head from 'next/head'
import { Inter, IBM_Plex_Mono } from 'next/font/google'
import '../styles/globals.css'

// Fontes auto-hospedadas pelo next/font (a CSP do vercel.json só aceita font-src 'self').
// Inter para leitura; IBM Plex Mono só para códigos de ativos.
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' })
const plexMono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-plex-mono', display: 'swap' })

export default function App({ Component, pageProps }: AppProps) {
  return (
    <>
      <Head>
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon.png" />
        <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
        <link rel="shortcut icon" href="/favicon.png" />
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
      </Head>
      <div className={`${inter.variable} ${plexMono.variable} font-sans`}>
        <Component {...pageProps} />
      </div>
    </>
  )
}
