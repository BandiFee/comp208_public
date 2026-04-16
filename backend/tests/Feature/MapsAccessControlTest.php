<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Http;
use Tests\Feature\Support\MapsProxyTestHelpers;
use Tests\TestCase;

class MapsAccessControlTest extends TestCase
{
    use MapsProxyTestHelpers;

    public function test_maps_proxy_requests_require_origin_header(): void
    {
        $this->postJson('/api/v1/maps/place-details', ['placeId' => 'place_123'])
            ->assertStatus(403)
            ->assertJsonPath('message', 'Origin header is required');
    }

    public function test_maps_proxy_rejects_disallowed_origin(): void
    {
        $this->allowOrigin('http://localhost:5173');

        $this->postJson('/api/v1/maps/place-details', ['placeId' => 'place_123'], ['Origin' => 'http://evil.local'])
            ->assertStatus(403)
            ->assertJsonPath('message', 'Origin not allowed');
    }

    public function test_maps_proxy_accepts_referer_when_origin_is_missing(): void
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

        $this->get('/api/v1/maps/place-photo?photoRef=test_photo_ref', [
            'Referer' => 'http://localhost:5173/explore',
        ])
            ->assertOk()
            ->assertHeader('Content-Type', 'image/jpeg')
            ->assertContent('binary-image-content');
    }
}
