<?php

namespace Tests\Feature;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\RateLimiter;
use Tests\Feature\Support\MapsProxyTestHelpers;
use Tests\TestCase;

class MapsPlacePhotoTest extends TestCase
{
    use MapsProxyTestHelpers;

    public function test_maps_proxy_place_photo_returns_binary_response(): void
    {
        $this->allowOrigin();
        $this->configureGoogleMapsConfig();

        Http::fake([
            'https://maps.googleapis.com/maps/api/place/photo*' => Http::response(
                'binary-image-content',
                200,
                ['Content-Type' => 'image/jpeg', 'Cache-Control' => 'public, max-age=60']
            ),
        ]);

        $this->get('/api/v1/maps/place-photo?photoRef=test_photo_ref', ['Origin' => 'http://localhost:5173'])
            ->assertOk()
            ->assertHeader('Content-Type', 'image/jpeg')
            ->assertContent('binary-image-content');
    }

    public function test_maps_proxy_place_photo_enforces_rate_limit(): void
    {
        $this->allowOrigin();
        $this->configureGoogleMapsConfig();

        RateLimiter::for('maps-place-photo', function (Request $request): Limit {
            return Limit::perMinute(1)->by((string) $request->ip());
        });

        Http::fake([
            'https://maps.googleapis.com/maps/api/place/photo*' => Http::response(
                'binary-image-content',
                200,
                ['Content-Type' => 'image/jpeg', 'Cache-Control' => 'public, max-age=60']
            ),
        ]);

        $this->get('/api/v1/maps/place-photo?photoRef=test_photo_ref', ['Origin' => 'http://localhost:5173'])
            ->assertOk();

        $this->get('/api/v1/maps/place-photo?photoRef=test_photo_ref', ['Origin' => 'http://localhost:5173'])
            ->assertStatus(429);
    }

    public function test_maps_proxy_place_photo_uses_cache_when_enabled(): void
    {
        $this->allowOrigin();
        $this->configureGoogleMapsConfig();
        config()->set('services.google_maps.enable_photo_cache', true);
        config()->set('services.google_maps.photo_cache_ttl_seconds', 86400);
        Cache::flush();

        Http::fake([
            'https://maps.googleapis.com/maps/api/place/photo*' => Http::response(
                'binary-image-content',
                200,
                ['Content-Type' => 'image/jpeg', 'Cache-Control' => 'public, max-age=60']
            ),
        ]);

        $endpoint = '/api/v1/maps/place-photo?photoRef=test_photo_ref&maxWidth=640';

        $this->get($endpoint, ['Origin' => 'http://localhost:5173'])
            ->assertOk()
            ->assertHeader('Content-Type', 'image/jpeg')
            ->assertContent('binary-image-content');

        $this->get($endpoint, ['Origin' => 'http://localhost:5173'])
            ->assertOk()
            ->assertHeader('Content-Type', 'image/jpeg')
            ->assertContent('binary-image-content');

        Http::assertSentCount(1);
    }

    public function test_maps_proxy_place_photo_validation_errors_return_json_422(): void
    {
        $this->allowOrigin();
        $this->configureGoogleMapsConfig();

        $this->get('/api/v1/maps/place-photo', ['Origin' => 'http://localhost:5173'])
            ->assertStatus(422)
            ->assertHeader('Content-Type', 'application/json');
    }

    public function test_maps_proxy_place_photo_accepts_long_photo_ref_values(): void
    {
        $this->allowOrigin();
        $this->configureGoogleMapsConfig();

        Http::fake([
            'https://maps.googleapis.com/maps/api/place/photo*' => Http::response(
                'binary-image-content',
                200,
                ['Content-Type' => 'image/jpeg']
            ),
        ]);

        $photoRef = str_repeat('a', 1200);

        $this->get("/api/v1/maps/place-photo?photoRef={$photoRef}", ['Origin' => 'http://localhost:5173'])
            ->assertOk()
            ->assertHeader('Content-Type', 'image/jpeg')
            ->assertContent('binary-image-content');
    }
}
