<?php

namespace App\Http\Controllers;

use App\Http\Requests\Maps\NearbySearchRequest;
use App\Http\Requests\Maps\PlaceDetailsRequest;
use App\Http\Requests\Maps\PlacePhotoRequest;
use App\Http\Requests\Maps\ReverseGeocodeRequest;
use App\Services\Maps\GoogleMapsClient;
use Illuminate\Http\JsonResponse;
use Symfony\Component\HttpFoundation\Response as BaseResponse;

class MapsController extends Controller
{
    /**
     * @var array<int, string>
     */
    private const ALLOWED_PLACE_FIELDS = [
        'place_id',
        'name',
        'formatted_address',
        'geometry',
        'address_components',
        'photos',
        'types',
        'rating',
        'user_ratings_total',
        'vicinity',
        'business_status',
        'opening_hours',
        'url',
        'website',
        'formatted_phone_number',
        'international_phone_number',
    ];

    public function __construct(
        private readonly GoogleMapsClient $googleMapsClient
    ) {}

    public function placeDetails(PlaceDetailsRequest $request): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => $this->googleMapsClient->placeDetails(
                $request->placeId(),
                $this->sanitizePlaceFields($request->fields())
            ),
        ]);
    }

    public function nearbySearch(NearbySearchRequest $request): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => $this->googleMapsClient->nearbySearch(
                $request->location(),
                $request->radius(),
                $request->keyword(),
                $request->placeType(),
                $request->pageToken()
            ),
        ]);
    }

    public function reverseGeocode(ReverseGeocodeRequest $request): JsonResponse
    {
        return response()->json([
            'success' => true,
            'data' => $this->googleMapsClient->reverseGeocode(
                $request->latitude(),
                $request->longitude()
            ),
        ]);
    }

    public function placePhoto(PlacePhotoRequest $request): BaseResponse
    {
        $photo = $this->googleMapsClient->placePhoto(
            $request->photoRef(),
            $request->maxWidth(),
            $request->maxHeight()
        );

        return response($photo['body'], 200, [
            'Content-Type' => $photo['contentType'],
            'Cache-Control' => $photo['cacheControl'],
        ]);
    }

    /**
     * @param  mixed  $fields
     * @return array<int, string>
     */
    private function sanitizePlaceFields(mixed $fields): array
    {
        $aliases = [
            'id' => 'place_id',
            'location' => 'geometry',
            'addressComponents' => 'address_components',
            'formattedAddress' => 'formatted_address',
            'displayName' => 'name',
        ];

        $requested = is_array($fields) ? $fields : [];
        $normalized = [];
        foreach ($requested as $field) {
            $value = trim((string) $field);
            if ($value === '') {
                continue;
            }
            $mapped = $aliases[$value] ?? $value;
            if (!in_array($mapped, self::ALLOWED_PLACE_FIELDS, true)) {
                continue;
            }
            if (!in_array($mapped, $normalized, true)) {
                $normalized[] = $mapped;
            }
        }

        if ($normalized === []) {
            return ['place_id', 'name', 'formatted_address', 'geometry'];
        }

        return $normalized;
    }
}
