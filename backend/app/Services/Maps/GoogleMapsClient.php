<?php

namespace App\Services\Maps;

use App\Support\ApiException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Throwable;

class GoogleMapsClient
{
    private const PLACE_DETAILS_ENDPOINT = 'https://maps.googleapis.com/maps/api/place/details/json';
    private const NEARBY_SEARCH_ENDPOINT = 'https://maps.googleapis.com/maps/api/place/nearbysearch/json';
    private const REVERSE_GEOCODE_ENDPOINT = 'https://maps.googleapis.com/maps/api/geocode/json';
    private const PLACE_PHOTO_ENDPOINT = 'https://maps.googleapis.com/maps/api/place/photo';

    /**
     * @param  array<int, string>  $fields
     * @return array{place: array<string, mixed>}
     */
    public function placeDetails(string $placeId, array $fields = []): array
    {
        $params = ['place_id' => trim($placeId)];
        if ($fields !== []) {
            $params['fields'] = implode(',', $fields);
        }

        $payload = $this->requestJson(self::PLACE_DETAILS_ENDPOINT, $params, 'place_details');
        $status = strtoupper(trim((string) ($payload['status'] ?? '')));

        if ($status === 'OK' && is_array($payload['result'] ?? null)) {
            return [
                'place' => $payload['result'],
            ];
        }

        if ($status === 'ZERO_RESULTS' || $status === 'NOT_FOUND') {
            throw new ApiException('No place details found', 404);
        }

        throw new ApiException($this->googleErrorMessage($payload, 'Place details failed'), 502);
    }

    /**
     * @param  array{lat: float, lng: float}  $location
     * @return array{places: array<int, array<string, mixed>>, nextPageToken: string|null}
     */
    public function nearbySearch(
        array $location,
        ?int $radius = null,
        ?string $keyword = null,
        ?string $type = null,
        ?string $pageToken = null
    ): array {
        $params = [
            'location' => sprintf('%F,%F', (float) $location['lat'], (float) $location['lng']),
            'radius' => max(1, (int) ($radius ?? 5000)),
        ];

        $normalizedPageToken = trim((string) ($pageToken ?? ''));
        if ($normalizedPageToken !== '') {
            $params['pagetoken'] = $normalizedPageToken;
        } else {
            $normalizedKeyword = trim((string) ($keyword ?? ''));
            if ($normalizedKeyword !== '') {
                $params['keyword'] = $normalizedKeyword;
            }

            $normalizedType = trim((string) ($type ?? ''));
            if ($normalizedType !== '') {
                $params['type'] = $normalizedType;
            }
        }

        $payload = $this->requestJson(self::NEARBY_SEARCH_ENDPOINT, $params, 'nearby_search');
        $status = strtoupper(trim((string) ($payload['status'] ?? '')));

        if ($status === 'OK' || $status === 'ZERO_RESULTS') {
            $results = is_array($payload['results'] ?? null) ? $payload['results'] : [];
            $nextPageToken = trim((string) ($payload['next_page_token'] ?? ''));

            return [
                'places' => array_values($results),
                'nextPageToken' => $nextPageToken !== '' ? $nextPageToken : null,
            ];
        }

        throw new ApiException($this->googleErrorMessage($payload, 'Nearby search failed'), 502);
    }

    /**
     * @return array{cityName: string, formattedAddress: string}
     */
    public function reverseGeocode(float $lat, float $lng): array
    {
        $payload = $this->requestJson(self::REVERSE_GEOCODE_ENDPOINT, [
            'latlng' => sprintf('%F,%F', $lat, $lng),
        ], 'reverse_geocode');

        $status = strtoupper(trim((string) ($payload['status'] ?? '')));
        if ($status !== 'OK' && $status !== 'ZERO_RESULTS') {
            throw new ApiException($this->googleErrorMessage($payload, 'Reverse geocoding failed'), 502);
        }

        $results = is_array($payload['results'] ?? null) ? $payload['results'] : [];

        return [
            'cityName' => $this->extractCityNameFromResults($results),
            'formattedAddress' => trim((string) ($results[0]['formatted_address'] ?? '')),
        ];
    }

    /**
     * @return array{body: string, contentType: string, cacheControl: string}
     */
    public function placePhoto(string $photoReference, ?int $maxWidth = null, ?int $maxHeight = null): array
    {
        $params = [
            'photoreference' => trim($photoReference),
        ];

        if ($maxWidth !== null && $maxWidth > 0) {
            $params['maxwidth'] = $maxWidth;
        }
        if ($maxHeight !== null && $maxHeight > 0) {
            $params['maxheight'] = $maxHeight;
        }
        if (!isset($params['maxwidth']) && !isset($params['maxheight'])) {
            $params['maxwidth'] = 640;
        }

        $request = function () use ($params): array {
            $response = $this->requestBinary(self::PLACE_PHOTO_ENDPOINT, $params);
            if ($response->successful()) {
                return [
                    'body' => $response->body(),
                    'contentType' => trim((string) $response->header('Content-Type', 'image/jpeg')),
                    'cacheControl' => trim((string) $response->header('Cache-Control', 'public, max-age=3600')),
                ];
            }

            throw new ApiException($this->extractErrorMessage($response, 'Place photo failed'), 502);
        };

        if (!$this->isPhotoCacheEnabled()) {
            return $request();
        }

        $cacheKey = $this->buildCacheKey(self::PLACE_PHOTO_ENDPOINT, 'place_photo', $params);

        return Cache::remember($cacheKey, now()->addSeconds($this->photoCacheTtlSeconds()), $request);
    }

    /**
     * @param  array<string, mixed>  $query
     * @return array<string, mixed>
     */
    private function requestJson(string $endpoint, array $query, string $cacheScope): array
    {
        $request = function () use ($endpoint, $query): array {
            try {
                $response = $this->httpClient()
                    ->acceptJson()
                    ->get($endpoint, $this->withApiKey($query));
            } catch (Throwable $exception) {
                throw new ApiException('Failed to reach Google Maps API', 502, $exception);
            }

            if (!$response->successful()) {
                throw new ApiException($this->extractErrorMessage($response, 'Google Maps API request failed'), 502);
            }

            $payload = $response->json();
            if (!is_array($payload)) {
                throw new ApiException('Google Maps API returned invalid JSON', 502);
            }

            return $payload;
        };

        if (!$this->isCacheEnabled()) {
            return $request();
        }

        $cacheKey = $this->buildCacheKey($endpoint, $cacheScope, $query);

        return Cache::remember($cacheKey, now()->addSeconds($this->cacheTtlSeconds()), $request);
    }

    /**
     * @param  array<string, mixed>  $query
     */
    private function requestBinary(string $endpoint, array $query): Response
    {
        try {
            return $this->httpClient()
                ->withOptions(['allow_redirects' => true])
                ->get($endpoint, $this->withApiKey($query));
        } catch (Throwable $exception) {
            throw new ApiException('Failed to reach Google Maps API', 502, $exception);
        }
    }

    /**
     * @param  array<string, mixed>  $query
     * @return array<string, mixed>
     */
    private function withApiKey(array $query): array
    {
        return $query + ['key' => $this->serverApiKey()];
    }

    private function httpClient(): PendingRequest
    {
        return Http::timeout($this->timeoutSeconds());
    }

    private function serverApiKey(): string
    {
        $apiKey = trim((string) config('services.google_maps.server_api_key', ''));
        if ($apiKey === '') {
            throw new ApiException('Google Maps server API key is not configured', 500);
        }

        return $apiKey;
    }

    private function timeoutSeconds(): int
    {
        return max(1, (int) config('services.google_maps.timeout_seconds', 10));
    }

    private function isCacheEnabled(): bool
    {
        return (bool) config('services.google_maps.enable_cache', true);
    }

    private function cacheTtlSeconds(): int
    {
        return max(1, (int) config('services.google_maps.cache_ttl_seconds', 900));
    }

    private function isPhotoCacheEnabled(): bool
    {
        return (bool) config('services.google_maps.enable_photo_cache', true);
    }

    private function photoCacheTtlSeconds(): int
    {
        return max(1, (int) config('services.google_maps.photo_cache_ttl_seconds', 86400));
    }

    /**
     * @param  array<string, mixed>  $payload
     */
    private function googleErrorMessage(array $payload, string $fallback): string
    {
        $status = trim((string) ($payload['status'] ?? ''));
        $errorMessage = trim((string) ($payload['error_message'] ?? ''));

        if ($errorMessage !== '') {
            return $errorMessage;
        }
        if ($status !== '') {
            return $fallback.' ('.$status.')';
        }

        return $fallback;
    }

    private function extractErrorMessage(Response $response, string $fallback): string
    {
        $payload = $response->json();
        if (is_array($payload)) {
            $errorMessage = trim((string) ($payload['error_message'] ?? ''));
            if ($errorMessage !== '') {
                return $errorMessage;
            }

            $status = trim((string) ($payload['status'] ?? ''));
            if ($status !== '') {
                return $fallback.' ('.$status.')';
            }
        }

        $body = trim($response->body());
        if ($body !== '') {
            return mb_strimwidth($body, 0, 500, '...');
        }

        return $fallback.' (HTTP '.$response->status().')';
    }

    /**
     * @param  array<int, array<string, mixed>>  $results
     */
    private function extractCityNameFromResults(array $results): string
    {
        $preferredTypes = [
            'locality',
            'postal_town',
            'administrative_area_level_2',
            'administrative_area_level_1',
        ];

        foreach ($results as $result) {
            $components = is_array($result['address_components'] ?? null)
                ? $result['address_components']
                : [];

            foreach ($preferredTypes as $type) {
                foreach ($components as $component) {
                    $types = is_array($component['types'] ?? null) ? $component['types'] : [];
                    if (!in_array($type, $types, true)) {
                        continue;
                    }

                    $value = trim((string) ($component['long_name'] ?? ''));
                    if ($value !== '') {
                        return $value;
                    }
                }
            }
        }

        return '';
    }

    /**
     * @param  array<string, mixed>  $query
     */
    private function buildCacheKey(string $endpoint, string $scope, array $query): string
    {
        ksort($query);
        $encodedQuery = json_encode($query);
        if (!is_string($encodedQuery)) {
            $encodedQuery = '';
        }

        return 'maps:'.sha1($endpoint.'|'.$scope.'|'.$encodedQuery);
    }
}
