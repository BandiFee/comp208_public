<?php

namespace Tests\Feature;

use Illuminate\Support\Facades\Http;
use Tests\Feature\Support\MapsProxyTestHelpers;
use Tests\TestCase;

class MapsPlaceFieldAliasContractTest extends TestCase
{
    use MapsProxyTestHelpers;

    public function test_place_details_field_alias_contract_matches_frontend_shared_map(): void
    {
        $this->allowOrigin();
        $this->configureGoogleMapsConfig();

        $aliasMap = $this->frontendPlaceFieldAliasMap();
        $this->assertNotSame([], $aliasMap, 'Frontend place field alias map could not be parsed');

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
            [
                'placeId' => 'place_123',
                'fields' => array_keys($aliasMap),
            ],
            ['Origin' => 'http://localhost:5173']
        )
            ->assertOk()
            ->assertJsonPath('success', true);

        $expectedFields = array_values($aliasMap);
        Http::assertSent(static function ($request) use ($expectedFields): bool {
            if (!str_starts_with($request->url(), 'https://maps.googleapis.com/maps/api/place/details/json')) {
                return false;
            }

            $rawQuery = (string) parse_url($request->url(), PHP_URL_QUERY);
            parse_str($rawQuery, $params);
            $fields = array_values(array_filter(explode(',', (string) ($params['fields'] ?? ''))));

            return $fields === $expectedFields;
        });
    }

    /**
     * @return array<string, string>
     */
    private function frontendPlaceFieldAliasMap(): array
    {
        $path = base_path('../frontend/src/features/route-planner/services/placesShared.js');
        if (!is_file($path)) {
            return [];
        }

        $source = file_get_contents($path);
        if (!is_string($source) || trim($source) === '') {
            return [];
        }

        if (!preg_match('/const\s+DEFAULT_PLACE_DETAILS_FIELD_MAP\s*=\s*\{(?P<body>[\s\S]*?)\n\}/', $source, $matches)) {
            return [];
        }

        $body = (string) ($matches['body'] ?? '');
        if ($body === '') {
            return [];
        }

        preg_match_all('/([A-Za-z0-9_]+)\s*:\s*[\'"]([^\'"]+)[\'"]/', $body, $pairs, PREG_SET_ORDER);
        if ($pairs === []) {
            return [];
        }

        $aliasMap = [];
        foreach ($pairs as $pair) {
            $alias = (string) ($pair[1] ?? '');
            $field = (string) ($pair[2] ?? '');
            if ($alias === '' || $field === '') {
                continue;
            }
            $aliasMap[$alias] = $field;
        }

        return $aliasMap;
    }
}

