<?php

namespace Tests\Feature;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\RateLimiter;
use Tests\Feature\Support\MapsProxyTestHelpers;
use Tests\TestCase;

class MapsPlaceDataEndpointsTest extends TestCase
{
    use MapsProxyTestHelpers;

    public function test_maps_proxy_validates_place_details_payload(): void
    {
        $this->allowOrigin();

        $this->postJson('/api/v1/maps/place-details', [], ['Origin' => 'http://localhost:5173'])
            ->assertStatus(422);
    }

    public function test_maps_proxy_returns_place_details_results(): void
    {
        $this->allowOrigin();
        $this->configureGoogleMapsConfig();

        Http::fake([
            'https://maps.googleapis.com/maps/api/place/details/json*' => Http::response([
                'status' => 'OK',
                'result' => [
                    'place_id' => 'place_123',
                    'name' => 'Liverpool',
                ],
            ], 200),
        ]);

        $this->postJson(
            '/api/v1/maps/place-details',
            ['placeId' => 'place_123'],
            ['Origin' => 'http://localhost:5173']
        )
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.place.place_id', 'place_123');
    }

    public function test_maps_proxy_maps_upstream_errors_to_502(): void
    {
        $this->allowOrigin();
        $this->configureGoogleMapsConfig();

        Http::fake([
            'https://maps.googleapis.com/maps/api/place/nearbysearch/json*' => Http::response([
                'status' => 'REQUEST_DENIED',
                'error_message' => 'The provided API key is invalid.',
            ], 200),
        ]);

        $this->postJson(
            '/api/v1/maps/nearby-search',
            [
                'location' => ['lat' => 53.405876, 'lng' => -2.965778],
                'radius' => 5000,
            ],
            ['Origin' => 'http://localhost:5173']
        )
            ->assertStatus(502)
            ->assertJsonPath('message', 'The provided API key is invalid.');
    }

    public function test_maps_proxy_enforces_rate_limit_for_place_details(): void
    {
        $this->allowOrigin();
        $this->configureGoogleMapsConfig();

        RateLimiter::for('maps-place-details', function (Request $request): Limit {
            return Limit::perMinute(1)->by((string) $request->ip());
        });

        Http::fake([
            'https://maps.googleapis.com/maps/api/place/details/json*' => Http::response([
                'status' => 'OK',
                'result' => [
                    'place_id' => 'place_123',
                ],
            ], 200),
        ]);

        $this->postJson(
            '/api/v1/maps/place-details',
            ['placeId' => 'place_123'],
            ['Origin' => 'http://localhost:5173']
        )->assertOk();

        $this->postJson(
            '/api/v1/maps/place-details',
            ['placeId' => 'place_123'],
            ['Origin' => 'http://localhost:5173']
        )->assertStatus(429);
    }

    public function test_maps_proxy_nearby_search_accepts_long_page_token_values(): void
    {
        $this->allowOrigin();
        $this->configureGoogleMapsConfig();

        Http::fake([
            'https://maps.googleapis.com/maps/api/place/nearbysearch/json*' => Http::response([
                'status' => 'OK',
                'results' => [],
                'next_page_token' => null,
            ], 200),
        ]);

        $pageToken = str_repeat('a', 1200);

        $this->postJson(
            '/api/v1/maps/nearby-search',
            [
                'location' => ['lat' => 53.405876, 'lng' => -2.965778],
                'radius' => 5000,
                'pageToken' => $pageToken,
            ],
            ['Origin' => 'http://localhost:5173']
        )
            ->assertOk()
            ->assertJsonPath('success', true);
    }

    public function test_maps_proxy_reverse_geocode_returns_city_name_and_address(): void
    {
        $this->allowOrigin();
        $this->configureGoogleMapsConfig();

        Http::fake([
            'https://maps.googleapis.com/maps/api/geocode/json*' => Http::response([
                'status' => 'OK',
                'results' => [
                    [
                        'formatted_address' => 'Liverpool, UK',
                        'address_components' => [
                            [
                                'long_name' => 'Liverpool',
                                'types' => ['locality', 'political'],
                            ],
                        ],
                    ],
                ],
            ], 200),
        ]);

        $this->get('/api/v1/maps/reverse-geocode?lat=53.405876&lng=-2.965778', ['Origin' => 'http://localhost:5173'])
            ->assertOk()
            ->assertJsonPath('success', true)
            ->assertJsonPath('data.cityName', 'Liverpool')
            ->assertJsonPath('data.formattedAddress', 'Liverpool, UK');
    }
}
