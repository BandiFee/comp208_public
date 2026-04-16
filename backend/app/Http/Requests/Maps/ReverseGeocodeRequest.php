<?php

namespace App\Http\Requests\Maps;

use App\Http\Requests\ApiFormRequest;

class ReverseGeocodeRequest extends ApiFormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'lat' => ['required', 'numeric', 'between:-90,90'],
            'lng' => ['required', 'numeric', 'between:-180,180'],
        ];
    }

    public function latitude(): float
    {
        return (float) $this->input('lat');
    }

    public function longitude(): float
    {
        return (float) $this->input('lng');
    }
}
