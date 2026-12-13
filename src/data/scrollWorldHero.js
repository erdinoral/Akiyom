const base = '/scroll-world';

const scrollWorldHero = {
  enabled: true,
  diveScroll: 1.15,
  connScroll: 0.75,
  crossfade: 0.12,
  hint: 'Kaydırarak keşfedin',
  sections: [
    {
      id: 'studio',
      label: 'Stüdyo',
      still: `${base}/k0-studio-wide.webp`,
      clip: `${base}/dive-0.mp4`,
      clipMobile: `${base}/dive-0-m.mp4`,
      accent: '#a78bfa',
      eyebrow: 'Web Stüdyosu',
      title: 'AKİYOM',
      body: 'Yazılım, Yapay Zeka ve Dijital Ürünler Adına Her Şey.',
      tags: ['Web Siteleri', 'E-Ticaret', 'Kurumsal Tasarım'],
      cta: { primary: { label: 'Projenizi Anlatın', action: 'form' } },
    },
    {
      id: 'uygulamalar',
      label: 'Uygulamalar',
      still: `${base}/k2-apps-wide.webp`,
      clip: `${base}/dive-1.mp4`,
      clipMobile: `${base}/dive-1-m.mp4`,
      accent: '#22d3ee',
      eyebrow: 'Windows Uygulamaları',
      title: 'İşinizi yöneten masaüstü yazılımlar',
      body: 'AkiPOS, Aki Finans ve Akizen PC ile satıştan finansa, PC performansından sistem sağlığına kadar her şey tek ekranda.',
      tags: ['AkiPOS', 'Aki Finans', 'Akizen PC'],
    },
    {
      id: 'yerel-ai',
      label: 'Yerel AI',
      still: `${base}/k4-ai-wide.webp`,
      clip: `${base}/dive-2.mp4`,
      clipMobile: `${base}/dive-2-m.mp4`,
      accent: '#c084fc',
      eyebrow: 'Yerel AI Stüdyoları',
      title: 'Kendi GPU’nuzda video ve müzik',
      body: 'MiniMax H3 ve M3 Studio ile bulut faturası olmadan, kendi bilgisayarınızda profesyonel video ve müzik üretin.',
      tags: ['MiniMax H3 Studio', 'MiniMax M3 Studio', 'NVIDIA'],
      cta: {
        primary: { label: 'Projenizi Anlatın', action: 'form' },
        secondary: { label: 'Projeleri İncele', href: '/projeler' },
      },
    },
  ],
  connectors: [`${base}/conn-0.mp4`, `${base}/conn-1.mp4`],
  connectorsMobile: [`${base}/conn-0-m.mp4`, `${base}/conn-1-m.mp4`],
};

export default scrollWorldHero;
