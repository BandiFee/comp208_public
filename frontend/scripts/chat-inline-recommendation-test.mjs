import assert from 'node:assert/strict'

import { buildInlineRecommendationLines } from '../src/features/route-planner/services/chatInlineRecommendationService.js'

const flattenSegments = (lines = []) => lines.flatMap((line) => (Array.isArray(line) ? line : []))

const findPlaceSegments = (lines = [], text = '') =>
  flattenSegments(lines).filter(
    (segment) => segment?.place && (!text || String(segment.text || '') === text)
  )

const run = () => {
  const fullTitleLines = buildInlineRecommendationLines(
    'Visit Kumamoto Castle, then head to Yufuin Onsen.',
    [
      {
        placeId: 'kumamoto-castle',
        title: 'Kumamoto Castle',
        query: 'Kumamoto, Japan',
        location: 'Kumamoto, Japan'
      },
      {
        placeId: 'yufuin-onsen',
        title: 'Yufuin Onsen',
        query: 'Yufuin - Oita',
        location: 'Oita, Japan'
      }
    ]
  )
  assert.equal(findPlaceSegments(fullTitleLines, 'Kumamoto Castle').length, 1, 'Full title should still match.')
  assert.equal(findPlaceSegments(fullTitleLines, 'Yufuin Onsen').length, 1, 'Second full title should still match.')

  const shortAliasLines = buildInlineRecommendationLines(
    'Kumamoto works well in the morning, then continue to Yufuin.',
    [
      {
        placeId: 'kumamoto-castle',
        title: 'Kumamoto Castle',
        query: 'Kumamoto, Japan',
        location: 'Kumamoto, Japan'
      },
      {
        placeId: 'yufuin-onsen',
        title: 'Yufuin Onsen',
        query: 'Yufuin - Oita',
        location: 'Oita, Japan'
      }
    ]
  )
  assert.deepEqual(
    findPlaceSegments(shortAliasLines, 'Kumamoto').map((segment) => segment.place.placeId),
    ['kumamoto-castle'],
    'Unique short alias should match its place.'
  )
  assert.deepEqual(
    findPlaceSegments(shortAliasLines, 'Yufuin').map((segment) => segment.place.placeId),
    ['yufuin-onsen'],
    'Derived short alias should match the onsen place.'
  )

  const ambiguousShortAliasLines = buildInlineRecommendationLines(
    'Kumamoto works as a day trip, and Kumamoto Castle is still worth a stop.',
    [
      {
        placeId: 'kumamoto-castle',
        title: 'Kumamoto Castle',
        query: 'Kumamoto, Japan',
        location: 'Kumamoto, Japan'
      },
      {
        placeId: 'kumamoto-station',
        title: 'Kumamoto Station',
        query: 'Kumamoto, Japan',
        location: 'Kumamoto, Japan'
      }
    ]
  )
  assert.equal(
    findPlaceSegments(ambiguousShortAliasLines, 'Kumamoto').length,
    0,
    'Ambiguous short alias should stay plain text.'
  )
  assert.equal(
    findPlaceSegments(ambiguousShortAliasLines, 'Kumamoto Castle').length,
    1,
    'Longer explicit title should still match when the short alias is ambiguous.'
  )

  const genericEnglishLines = buildInlineRecommendationLines(
    'The museum stays open late on Fridays.',
    [
      {
        placeId: 'tokyo-national-museum',
        title: 'Tokyo National Museum',
        query: 'museum'
      }
    ]
  )
  assert.equal(
    findPlaceSegments(genericEnglishLines, 'museum').length,
    0,
    'Generic English place terms should not match on their own.'
  )

  const markdownAndCitationText = 'Check the [official site](https://example.com). Kumamoto Castle is worth a stop.'
  const citationStartIndex = markdownAndCitationText.indexOf('Kumamoto Castle')
  const markdownAndCitationLines = buildInlineRecommendationLines(
    markdownAndCitationText,
    [
      {
        placeId: 'kumamoto-castle',
        title: 'Kumamoto Castle',
        query: 'Kumamoto, Japan',
        location: 'Kumamoto, Japan'
      }
    ],
    [
      {
        startIndex: citationStartIndex,
        endIndex: citationStartIndex + 'Kumamoto Castle'.length,
        url: 'https://source.example.com',
        title: 'Source'
      }
    ]
  )
  const flattenedMarkdownAndCitation = flattenSegments(markdownAndCitationLines)
  const markdownLink = flattenedMarkdownAndCitation.find((segment) => segment?.url === 'https://example.com')
  assert.equal(markdownLink?.text, 'official site', 'Markdown links should still be segmented as links.')
  const citationSegment = flattenedMarkdownAndCitation.find(
    (segment) => segment?.url === 'https://source.example.com'
  )
  assert.equal(citationSegment?.text, 'Kumamoto Castle', 'Citation segments should remain intact.')
  assert.equal(
    findPlaceSegments(markdownAndCitationLines, 'Kumamoto Castle').length,
    0,
    'Citation text should not be converted into a place anchor.'
  )

  console.log('Chat inline recommendation tests passed.')
}

run()
