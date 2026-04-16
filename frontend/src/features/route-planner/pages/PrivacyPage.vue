<script setup>
import { RouterLink } from 'vue-router'
import { SITE_NAME } from '../../../seo/siteMetadata'

const storageItems = [
  {
    label: 'Chats and AI recommendations',
    detail: 'Saved chat history, chat titles, suggested places, selected AI model, and panel position.'
  },
  {
    label: 'Trips and planner state',
    detail: 'Saved trips, trip details, selected trip page, planner state, and map viewport for trip planning.'
  },
  {
    label: 'Explore search state',
    detail: 'Search query, city, nearby result state, saved places, and explore map viewport.'
  },
  {
    label: 'Photo cache index',
    detail: 'A browser-side cache index for map and place photos to reduce repeated downloads.'
  },
  {
    label: 'Privacy notice state',
    detail: 'Whether you already dismissed the privacy notice shown on first visit.'
  }
]

const thirdPartyItems = [
  {
    label: 'Google Maps and Google Places',
    detail:
      'Used to render maps, autocomplete locations, reverse geocode places, and support related map features. Google may process technical request data when these services are loaded or used.'
  },
  {
    label: 'Backend AI provider',
    detail:
      'Travel chat messages are sent to the backend AI provider configured for this app so the assistant can generate responses and place suggestions.'
  }
]

const controlItems = [
  'Clear your browser site data or local storage for this site to remove locally saved chats, trips, cached state, and notice preferences.',
  'Control location access through your browser or device settings. SíTrip only requests location when you actively use a current-location feature.',
  'If you do not want local persistence, avoid saving trips or chats on a shared browser profile and clear site data after use.'
]

const lastUpdated = '2 April 2026'
</script>

<template>
  <div class="privacy-page">
    <section class="privacy-hero">
      <div class="privacy-hero__inner">
        <p class="privacy-kicker">Privacy Policy</p>
        <h1>{{ SITE_NAME }} privacy and data use</h1>
        <p class="privacy-lead">
          This page explains what {{ SITE_NAME }} stores in your browser, when it asks for your
          location, and which third-party services are used to power maps and AI features.
        </p>

        <div class="privacy-actions">
          <RouterLink to="/" class="privacy-action primary">Back to home</RouterLink>
          <RouterLink to="/explore" class="privacy-action secondary">Open the app</RouterLink>
        </div>
      </div>
    </section>

    <section class="privacy-section">
      <div class="privacy-section__heading">
        <span class="privacy-section__eyebrow">Overview</span>
        <h2>What this app processes</h2>
      </div>
      <div class="privacy-copy">
        <p>
          {{ SITE_NAME }} is a travel planning web app that helps users explore places, save trips,
          and generate AI-assisted travel ideas. To provide those features, the app stores some
          information in your browser and sends selected requests to Google Maps services and a
          backend AI provider.
        </p>
        <p>
          The current backend API does not rely on browser credential cookies for sign-in or session
          authentication. Some third-party services loaded by the app may use cookies or similar
          technologies outside our direct control when their tools are used in your browser.
        </p>
      </div>
    </section>

    <section class="privacy-section">
      <div class="privacy-section__heading">
        <span class="privacy-section__eyebrow">Browser storage</span>
        <h2>What SíTrip stores locally</h2>
      </div>
      <div class="privacy-card-grid">
        <article v-for="item in storageItems" :key="item.label" class="privacy-card">
          <h3>{{ item.label }}</h3>
          <p>{{ item.detail }}</p>
        </article>
      </div>
    </section>

    <section class="privacy-section">
      <div class="privacy-section__heading">
        <span class="privacy-section__eyebrow">Location permissions</span>
        <h2>How location access works</h2>
      </div>
      <div class="privacy-copy">
        <p>
          {{ SITE_NAME }} only requests access to your current location when you choose a current
          location feature, such as centering the map around where you are. If you deny permission,
          the app continues to work, but current-location features may be unavailable.
        </p>
        <p>
          The app does not continuously track your position in the background. It uses a one-time
          browser geolocation request when you trigger that action.
        </p>
      </div>
    </section>

    <section class="privacy-section">
      <div class="privacy-section__heading">
        <span class="privacy-section__eyebrow">Third parties</span>
        <h2>Services used to deliver maps and AI</h2>
      </div>
      <div class="privacy-card-grid">
        <article v-for="item in thirdPartyItems" :key="item.label" class="privacy-card">
          <h3>{{ item.label }}</h3>
          <p>{{ item.detail }}</p>
        </article>
      </div>
    </section>

    <section class="privacy-section">
      <div class="privacy-section__heading">
        <span class="privacy-section__eyebrow">Data controls</span>
        <h2>How to manage or remove your data</h2>
      </div>
      <ul class="privacy-list">
        <li v-for="item in controlItems" :key="item">{{ item }}</li>
      </ul>
    </section>

    <section class="privacy-section">
      <div class="privacy-section__heading">
        <span class="privacy-section__eyebrow">Project details</span>
        <h2>Ownership and updates</h2>
      </div>
      <div class="privacy-copy">
        <p>
          {{ SITE_NAME }} is a COMP208 Group 5 project associated with the University of Liverpool
          Year 25-26 work referenced across the app. This privacy page is a product-level disclosure
          for the current implementation and should be reviewed again if analytics, advertising, or
          session replay tools are added later.
        </p>
        <p>Last updated: {{ lastUpdated }}.</p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.privacy-page {
  width: 100%;
  min-height: 100vh;
  min-height: 100dvh;
  overflow: auto;
  background:
    radial-gradient(circle at top left, rgba(255, 255, 255, 0.92) 0%, rgba(255, 255, 255, 0) 34%),
    linear-gradient(180deg, #f8f7f4 0%, #f3f5fb 52%, #f6f7fb 100%);
  color: #1f2937;
}

.privacy-hero,
.privacy-section {
  width: min(1040px, calc(100% - 32px));
  margin: 0 auto;
}

.privacy-hero {
  padding: 48px 0 28px;
}

.privacy-hero__inner {
  padding: 34px;
  border: 1px solid rgba(203, 213, 225, 0.58);
  border-radius: 32px;
  background: #ffffff;
  box-shadow: 0 18px 40px rgba(15, 23, 42, 0.05);
}

.privacy-kicker,
.privacy-section__eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 10px;
  padding: 8px 12px;
  border: 1px solid rgba(203, 213, 225, 0.64);
  border-radius: 999px;
  background: #f5f6fa;
  color: #111827;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.privacy-hero h1,
.privacy-section h2 {
  margin: 0;
  letter-spacing: -0.03em;
}

.privacy-hero h1 {
  max-width: 780px;
  font-size: clamp(2.2rem, 3.5vw, 4.2rem);
  line-height: 0.96;
}

.privacy-lead {
  max-width: 760px;
  margin: 18px 0 0;
  font-size: 1.05rem;
  line-height: 1.75;
  color: #5b6473;
}

.privacy-actions {
  margin-top: 24px;
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.privacy-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 46px;
  padding: 0 18px;
  border-radius: 999px;
  font-size: 0.95rem;
  font-weight: 700;
  text-decoration: none;
  transition: transform 160ms ease, box-shadow 160ms ease, background-color 160ms ease;
}

.privacy-action.primary {
  background: #111827;
  color: #ffffff;
  box-shadow: 0 14px 28px rgba(17, 24, 39, 0.12);
}

.privacy-action.secondary {
  border: 1px solid rgba(203, 213, 225, 0.72);
  background: #ffffff;
  color: #111827;
}

.privacy-action:hover,
.privacy-action:focus-visible {
  transform: translateY(-1px);
  box-shadow: 0 10px 24px rgba(15, 23, 42, 0.06);
}

.privacy-section {
  padding: 0 0 26px;
}

.privacy-section__heading {
  display: grid;
  gap: 6px;
  margin-bottom: 18px;
}

.privacy-section h2 {
  font-size: clamp(1.5rem, 2vw, 2.15rem);
}

.privacy-copy {
  display: grid;
  gap: 14px;
}

.privacy-copy p {
  margin: 0;
  max-width: 860px;
  font-size: 1rem;
  line-height: 1.8;
  color: #5b6473;
}

.privacy-card-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.privacy-card {
  padding: 20px;
  border: 1px solid rgba(203, 213, 225, 0.58);
  border-radius: 22px;
  background: #ffffff;
  box-shadow: 0 16px 34px rgba(15, 23, 42, 0.05);
}

.privacy-card h3 {
  margin: 0 0 10px;
  font-size: 1rem;
  color: #111827;
}

.privacy-card p {
  margin: 0;
  color: #5b6473;
  line-height: 1.72;
}

.privacy-list {
  margin: 0;
  padding-left: 20px;
  display: grid;
  gap: 10px;
  color: #4b5563;
  line-height: 1.75;
}

@media (max-width: 780px) {
  .privacy-page {
    padding-bottom: 24px;
  }

  .privacy-hero,
  .privacy-section {
    width: min(100%, calc(100% - 24px));
  }

  .privacy-hero {
    padding-top: 24px;
  }

  .privacy-hero__inner {
    padding: 24px 20px;
    border-radius: 24px;
  }

  .privacy-card-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
