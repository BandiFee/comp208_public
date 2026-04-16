<?php

use App\Http\Controllers\MapsController;
use Illuminate\Support\Facades\Route;

Route::prefix('maps')->group(function (): void {
    Route::post('/place-details', [MapsController::class, 'placeDetails'])
        ->middleware('throttle:maps-place-details');

    Route::post('/nearby-search', [MapsController::class, 'nearbySearch'])
        ->middleware('throttle:maps-nearby-search');

    Route::get('/reverse-geocode', [MapsController::class, 'reverseGeocode'])
        ->middleware('throttle:maps-reverse-geocode');

    Route::get('/place-photo', [MapsController::class, 'placePhoto'])
        ->middleware('throttle:maps-place-photo');
});
