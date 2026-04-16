<?php

namespace Tests\Feature\Support;

trait MapsProxyTestHelpers
{
    protected function allowOrigin(string $origin = 'http://localhost:5173'): void
    {
        putenv("CORS_ORIGIN={$origin}");
        $_ENV['CORS_ORIGIN'] = $origin;
        $_SERVER['CORS_ORIGIN'] = $origin;

        config()->set('cors.allowed_origins', [$origin]);
    }

    protected function configureGoogleMapsConfig(): void
    {
        config()->set('services.google_maps.server_api_key', 'test-server-key');
        config()->set('services.google_maps.timeout_seconds', 10);
        config()->set('services.google_maps.enable_cache', false);
        config()->set('services.google_maps.cache_ttl_seconds', 900);
        config()->set('services.google_maps.enable_photo_cache', false);
        config()->set('services.google_maps.photo_cache_ttl_seconds', 86400);
    }

    protected function makeImageBinary(int $width, int $height, string $format = 'png'): string
    {
        if (!function_exists('imagecreatetruecolor') || !function_exists('imagepng') || !function_exists('imagedestroy')) {
            $this->markTestSkipped('GD extension is required for image transformation tests.');
        }

        $canvas = imagecreatetruecolor($width, $height);
        if ($canvas === false) {
            $this->fail('Failed to create GD image for test fixture.');
        }

        $background = imagecolorallocate($canvas, 20, 120, 220);
        imagefilledrectangle($canvas, 0, 0, $width, $height, $background);

        ob_start();
        $encoded = false;

        if ($format === 'jpeg' && function_exists('imagejpeg')) {
            $encoded = imagejpeg($canvas, null, 90);
        } else {
            $encoded = imagepng($canvas);
        }

        $payload = ob_get_clean();
        imagedestroy($canvas);

        if (!$encoded || !is_string($payload) || $payload === '') {
            $this->fail('Failed to encode GD image fixture.');
        }

        return $payload;
    }

    protected function assertImageDimensions(string $binary, int $expectedWidth, int $expectedHeight): void
    {
        $info = getimagesizefromstring($binary);
        if (!is_array($info)) {
            $this->fail('Expected image binary response, got unreadable payload.');
        }

        $this->assertSame($expectedWidth, (int) ($info[0] ?? 0));
        $this->assertSame($expectedHeight, (int) ($info[1] ?? 0));
    }
}
