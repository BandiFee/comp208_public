import { promises as fs } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const frontendRoot = process.cwd()
const routerPath = path.join(frontendRoot, 'src/router/index.js')

const routeAssertions = [
  { path: '/', page: 'HomePage.vue' },
  { path: '/explore', page: 'ExplorePage.vue' },
  { path: '/trips', page: 'TripsPage.vue' },
  { path: '/trip/:tripId', page: 'TripDetailPage.vue' },
  { path: '/chat', page: 'ChatPage.vue' },
  { path: '/chat/:chatId', page: 'ChatPage.vue' },
  { path: '/privacy', page: 'PrivacyPage.vue' }
]

const criticalFiles = [
  'src/App.vue',
  'src/features/route-planner/components/MapViewport.vue',
  'src/features/route-planner/components/MultiStopRoutePlanner.vue',
  'src/features/route-planner/components/CreateTripModal.vue',
  'src/features/route-planner/components/SaveToTripModal.vue',
  'src/features/route-planner/components/chat/ChatConversationPanel.vue'
]

const failures = []

const run = async () => {
  const routerContent = await fs.readFile(routerPath, 'utf8')

  for (const assertion of routeAssertions) {
    if (!routerContent.includes(`path: '${assertion.path}'`)) {
      failures.push(`Missing route declaration for ${assertion.path}.`)
    }

    const pagePath = path.join(frontendRoot, 'src/features/route-planner/pages', assertion.page)
    try {
      await fs.access(pagePath)
    } catch {
      failures.push(`Missing page component ${assertion.page} for route ${assertion.path}.`)
    }
  }

  for (const relativePath of criticalFiles) {
    try {
      await fs.access(path.join(frontendRoot, relativePath))
    } catch {
      failures.push(`Missing critical frontend file ${relativePath}.`)
    }
  }

  if (failures.length > 0) {
    console.error('Frontend smoke checks failed:\n')
    for (const failure of failures) {
      console.error(`- ${failure}`)
    }
    process.exit(1)
  }

  console.log(`Frontend smoke checks passed (${routeAssertions.length} routes, ${criticalFiles.length} critical files).`)
}

run().catch((error) => {
  console.error(error)
  process.exit(1)
})

