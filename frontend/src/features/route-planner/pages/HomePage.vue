<script setup>
import { RouterLink } from 'vue-router'
import {
  SITE_NAME,
  SITE_TAGLINE
} from '../../../seo/siteMetadata'

const featureCards = [
  {
    title: 'Explore places faster',
    copy: 'Search cities, attractions, and landmarks on an interactive map before you decide what belongs in your trip.'
  },
  {
    title: 'Build clear itineraries',
    copy: 'Save stops into trips, organize travel days, and keep your route planner focused on what matters.'
  },
  {
    title: 'Ask AI for ideas',
    copy: 'Use travel chat to get destination inspiration, route suggestions, and itinerary starting points in one place.'
  }
]

const faqs = [
  {
    question: 'What does SíTrip help with?',
    answer: `${SITE_NAME} works as an AI travel planner, itinerary planner, and route planner for discovering places and organizing trips.`
  },
  {
    question: 'What can I do on SíTrip?',
    answer: `Use ${SITE_NAME} to explore places on the map, save stops into trips, and ask AI for travel ideas in one workflow.`
  },
  {
    question: 'Why use SíTrip for trip planning?',
    answer: `${SITE_NAME} keeps map discovery, saved trip building, and AI travel help in one streamlined workflow so planning feels faster and clearer.`
  }
]

const contactEmail = 'sgjfei4@liverpool.ac.uk'
</script>

<template>
  <div class="home-page">
    <section class="hero-shell">
      <header class="hero-topbar">
        <RouterLink to="/" class="brand-lockup" aria-label="SíTrip home">
          <img src="/favicon-full.png" alt="SíTrip logo" class="brand-logo" />
          <span class="brand-text">{{ SITE_NAME }}</span>
        </RouterLink>

        <nav class="hero-nav" aria-label="Primary">
          <RouterLink to="/explore" class="hero-nav-link">Explore</RouterLink>
          <RouterLink to="/trips" class="hero-nav-link">Trips</RouterLink>
          <RouterLink to="/chat" class="hero-nav-link">Chat</RouterLink>
        </nav>
      </header>

      <div class="hero-grid">
        <div class="hero-copy">
          <span class="hero-kicker">{{ SITE_TAGLINE }}</span>
          <h1>{{ SITE_NAME }}</h1>
          <p class="hero-lead">
            {{ SITE_NAME }} helps travelers explore cities, build itineraries, and plan smarter travel
            days with AI-powered maps and trip tools.
          </p>
          <p class="hero-support">
            Use {{ SITE_NAME }} as your travel planner, itinerary planner, or route planner whether you
            want a quick city search, a saved trip board, or an AI travel chat for fresh ideas.
          </p>

          <div class="hero-actions">
            <RouterLink to="/explore" class="cta-button primary">Start Exploring</RouterLink>
            <RouterLink to="/trips" class="cta-button secondary">Open Trips</RouterLink>
            <RouterLink to="/chat" class="cta-button subtle">Try AI Chat</RouterLink>
          </div>
        </div>

        <aside class="hero-panel" aria-label="SíTrip overview">
          <div class="hero-panel-chip">AI travel planner</div>
          <h2>Plan better travel days</h2>
          <p>
            {{ SITE_NAME }} brings together map discovery, saved trip building, and AI travel help in
            one focused web app.
          </p>

          <dl class="hero-stats">
            <div class="hero-stat">
              <dt>Main use cases</dt>
              <dd>Explore, Trips, Chat</dd>
            </div>
            <div class="hero-stat">
              <dt>Product identity</dt>
              <dd>{{ SITE_NAME }} by COMP208-Group5 <br/>
                University of Liverpool Year 25-26</dd>
            </div>
          </dl>
        </aside>
      </div>
    </section>

    <section class="content-section">
      <div class="section-heading">
        <span class="section-eyebrow">Why people search {{ SITE_NAME }}</span>
        <h2>{{ SITE_NAME }} combines the core travel planning tools in one place.</h2>
      </div>

      <div class="feature-grid">
        <article v-for="card in featureCards" :key="card.title" class="feature-card">
          <h3>{{ card.title }}</h3>
          <p>{{ card.copy }}</p>
        </article>
      </div>
    </section>

    <section class="content-section faq-section">
      <div class="section-heading">
        <span class="section-eyebrow">FAQ</span>
        <h2>Quick answers about {{ SITE_NAME }}</h2>
      </div>

      <div class="faq-grid">
        <article v-for="item in faqs" :key="item.question" class="faq-card">
          <h3>{{ item.question }}</h3>
          <p>{{ item.answer }}</p>
        </article>
      </div>
    </section>

    <footer class="home-footer">
      <div class="footer-brand">{{ SITE_NAME }}</div>
      <p>
        An AI travel planner and itinerary planner for discovering places,
        organizing trips, and planning better journeys.
      </p>
      <p class="footer-search-copy">
        SiTrip helps travelers discover places, organize trips, and plan better journeys.
      </p>
      <div class="footer-links">
        <a :href="`mailto:${contactEmail}`" class="footer-link">Contact</a>
        <RouterLink to="/privacy" class="footer-link">Privacy</RouterLink>
      </div>
    </footer>
  </div>
</template>

<style scoped>
.home-page {
  min-height: 100%;
  overflow-y: auto;
  background:
    radial-gradient(circle at top left, rgba(255, 255, 255, 0.92) 0%, rgba(255, 255, 255, 0) 34%),
    linear-gradient(180deg, #f8f7f4 0%, #f3f5fb 52%, #f6f7fb 100%);
  color: #1f2937;
  font-family: 'Google Sans', Roboto, 'Noto Sans', sans-serif;
}

.hero-shell,
.content-section,
.home-footer {
  width: min(1120px, calc(100% - 40px));
  margin: 0 auto;
}

.hero-shell {
  padding: 18px 0 44px;
}

.hero-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 48px;
}

.brand-lockup {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  color: inherit;
  text-decoration: none;
}

.brand-logo {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  background: #ffffff;
  border: 1px solid rgba(203, 213, 225, 0.6);
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.05);
}

.brand-text {
  font-size: 22px;
  font-weight: 800;
  letter-spacing: -0.03em;
  color: #111827;
}

.hero-nav {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px;
  border: 1px solid rgba(203, 213, 225, 0.7);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.9);
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.05);
}

.hero-nav-link {
  padding: 10px 14px;
  border-radius: 999px;
  color: #4b5563;
  text-decoration: none;
  font-weight: 600;
  transition: background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}

.hero-nav-link:hover,
.hero-nav-link:focus-visible {
  background: #f3f4f6;
  color: #111827;
  box-shadow: inset 0 0 0 1px #d1d5db;
}

.hero-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.25fr) minmax(280px, 0.75fr);
  gap: 28px;
  align-items: center;
}

.hero-copy,
.hero-panel,
.feature-card,
.faq-card {
  border: 1px solid rgba(203, 213, 225, 0.58);
  background: #ffffff;
  box-shadow: 0 18px 40px rgba(15, 23, 42, 0.05);
}

.hero-copy {
  padding: 34px;
  border-radius: 32px;
}

.hero-kicker,
.hero-panel-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 999px;
  background: #f5f6fa;
  color: #111827;
  border: 1px solid rgba(203, 213, 225, 0.64);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.section-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 999px;
  background: #111827;
  color: #ffffff;
  border: 1px solid #111827;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.hero-copy h1 {
  margin: 18px 0 14px;
  font-size: clamp(3rem, 8vw, 5.6rem);
  line-height: 0.96;
  letter-spacing: -0.06em;
  color: #111827;
}

.hero-lead,
.hero-support,
.hero-panel p,
.feature-card p,
.faq-card p,
.alias-copy,
.home-footer p {
  color: #4b5563;
  font-size: 17px;
  line-height: 1.7;
}

.hero-support {
  margin-top: 12px;
}

.hero-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 28px;
}

.cta-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 48px;
  padding: 0 18px;
  border-radius: 14px;
  border: 1px solid transparent;
  font-weight: 700;
  text-decoration: none;
  transition:
    transform 140ms ease,
    box-shadow 140ms ease,
    background-color 140ms ease,
    border-color 140ms ease,
    color 140ms ease;
}

.cta-button:hover,
.cta-button:focus-visible {
  transform: translateY(-1px);
}

.cta-button.primary {
  background: #111827;
  color: #ffffff;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.24);
}

.cta-button.secondary {
  background: #ffffff;
  border-color: #d1d5db;
  color: #111827;
}

.cta-button.subtle {
  background: #ffffff;
  border-color: #d1d5db;
  color: #374151;
}

.cta-button.primary:hover,
.cta-button.primary:focus-visible {
  background: #000000;
}

.cta-button.secondary:hover,
.cta-button.secondary:focus-visible,
.cta-button.subtle:hover,
.cta-button.subtle:focus-visible {
  background: #ffffff;
  border-color: #111827;
  color: #111827;
  box-shadow: 0 4px 12px rgba(17, 24, 39, 0.12);
}

.hero-panel {
  padding: 28px;
  border-radius: 28px;
  display: flex;
  flex-direction: column;
  gap: 18px;
  background:
    linear-gradient(180deg, #ffffff 0%, #fbfbfd 100%);
}

.hero-panel h2,
.section-heading h2 {
  font-size: clamp(1.7rem, 4vw, 2.6rem);
  line-height: 1.08;
  letter-spacing: -0.04em;
  color: #111827;
}

.hero-stats {
  display: grid;
  gap: 14px;
}

.hero-stat {
  padding: 14px 16px;
  border-radius: 18px;
  background: #f8f8fb;
  border: 1px solid rgba(203, 213, 225, 0.55);
}

.hero-stat dt {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #6b7280;
  margin-bottom: 6px;
}

.hero-stat dd {
  color: #111827;
  font-size: 16px;
  font-weight: 600;
}

.content-section {
  padding: 28px 0 0;
}

.section-heading {
  max-width: 760px;
  margin-bottom: 22px;
}

.feature-grid,
.faq-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 18px;
}

.feature-card,
.faq-card {
  padding: 24px;
  border-radius: 24px;
}

.feature-card h3,
.faq-card h3 {
  margin-bottom: 12px;
  font-size: 20px;
  line-height: 1.2;
  font-weight: 700;
  color: #111827;
}

.faq-section {
  padding-bottom: 28px;
}

.home-footer {
  padding: 12px 0 44px;
  border-top: 1px solid rgba(203, 213, 225, 0.65);
  margin-top: 10px;
}

.footer-brand {
  margin-bottom: 8px;
  font-size: 20px;
  font-weight: 800;
  letter-spacing: -0.03em;
  color: #111827;
}

.footer-search-copy {
  margin-top: 10px;
  font-size: 13px;
  line-height: 1.6;
  color: #6b7280;
}

.footer-links {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
}

.footer-link {
  color: #111827;
  font-weight: 700;
  text-decoration: none;
  border-bottom: 1px solid rgba(17, 24, 39, 0.16);
}

.footer-link:hover,
.footer-link:focus-visible {
  border-bottom-color: rgba(17, 24, 39, 0.68);
}

@media (max-width: 960px) {
  .hero-grid,
  .feature-grid,
  .faq-grid {
    grid-template-columns: 1fr;
  }

  .hero-topbar {
    flex-direction: column;
    align-items: flex-start;
    margin-bottom: 28px;
  }
}

@media (max-width: 640px) {
  .hero-shell,
  .content-section,
  .home-footer {
    width: min(100%, calc(100% - 28px));
  }

  .hero-shell {
    padding-top: 18px;
  }

  .hero-copy,
  .hero-panel,
  .feature-card,
  .faq-card {
    padding: 22px;
  }

  .hero-nav {
    width: 100%;
    justify-content: space-between;
  }

  .hero-nav-link {
    flex: 1;
    text-align: center;
  }
}
</style>
