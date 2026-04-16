import { createRouter, createWebHistory } from 'vue-router'
import { SITE_DEFAULT_KEYWORDS, SITE_NAME } from '../seo/siteMetadata'

const HomePage = () => import('../features/route-planner/pages/HomePage.vue')
const TripsPage = () => import('../features/route-planner/pages/TripsPage.vue')
const TripDetailPage = () => import('../features/route-planner/pages/TripDetailPage.vue')
const ExplorePage = () => import('../features/route-planner/pages/ExplorePage.vue')
const ChatPage = () => import('../features/route-planner/pages/ChatPage.vue')
const PrivacyPage = () => import('../features/route-planner/pages/PrivacyPage.vue')

const buildSeoMeta = (seo = {}) => ({
  seo: {
    keywords: SITE_DEFAULT_KEYWORDS,
    ...seo
  }
})

const routes = [
  {
    path: '/',
    name: 'home',
    component: HomePage,
    meta: buildSeoMeta({
      title: `${SITE_NAME} | AI Travel Planner`,
      description:
        `${SITE_NAME}, also searched as SiTrip, Sí Trip, and Si Trip, is an AI travel planner from ` +
        `University of Liverpool COMP208-Group5 Year 25-26 for exploring destinations, building itineraries, and planning smarter travel days.`,
      canonicalPath: '/'
    })
  },
  {
    path: '/trips',
    name: 'trip-planner',
    component: TripsPage,
    meta: buildSeoMeta({
      title: `Trip Planner | ${SITE_NAME}`,
      description:
        `Build itineraries, save places, and organize better travel days with ${SITE_NAME}, the AI ` +
        `trip planner from University of Liverpool COMP208-Group5 Year 25-26.`,
      canonicalPath: '/trips'
    })
  },
  {
    path: '/trip/:tripId',
    name: 'trip-detail',
    component: TripDetailPage,
    meta: buildSeoMeta({
      title: `Trip Planner | ${SITE_NAME}`,
      description:
        `Organize saved trip stops and route details with ${SITE_NAME}, the AI trip planner from University of Liverpool COMP208-Group5 Year 25-26.`,
      canonicalPath: '/trips',
      robots: 'noindex,follow'
    })
  },
  {
    path: '/chat',
    name: 'chat',
    component: ChatPage,
    meta: buildSeoMeta({
      title: `AI Travel Chat | ${SITE_NAME}`,
      description:
        `Ask ${SITE_NAME} for travel ideas, itinerary suggestions, and smarter route planning help in AI chat.`,
      canonicalPath: '/chat'
    })
  },
  {
    path: '/chat/:chatId',
    name: 'chat-thread',
    component: ChatPage,
    meta: buildSeoMeta({
      title: `AI Travel Chat | ${SITE_NAME}`,
      description:
        `Plan travel ideas and itinerary starting points with ${SITE_NAME} AI chat.`,
      canonicalPath: '/chat',
      robots: 'noindex,follow'
    })
  },
  {
    path: '/explore',
    name: 'explore',
    component: ExplorePage,
    meta: buildSeoMeta({
      title: `Explore Trips | ${SITE_NAME}`,
      description:
        `Explore cities, attractions, and map-based travel ideas with ${SITE_NAME}, the AI travel planner ` +
        `also searched as SiTrip and Sí Trip.`,
      canonicalPath: '/explore'
    })
  },
  {
    path: '/privacy',
    name: 'privacy',
    component: PrivacyPage,
    meta: buildSeoMeta({
      title: `Privacy Policy | ${SITE_NAME}`,
      description:
        `Read how ${SITE_NAME} handles browser storage, location permissions, Google Maps services, and AI chat data.`,
      canonicalPath: '/privacy'
    })
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/'
  }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

export default router
