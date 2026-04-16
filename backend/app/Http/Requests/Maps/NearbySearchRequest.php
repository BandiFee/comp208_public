<?php

namespace App\Http\Requests\Maps;

use App\Http\Requests\ApiFormRequest;

class NearbySearchRequest extends ApiFormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'location' => ['required', 'array'],
            'location.lat' => ['required', 'numeric', 'between:-90,90'],
            'location.lng' => ['required', 'numeric', 'between:-180,180'],
            'radius' => ['nullable', 'integer', 'min:1', 'max:50000'],
            'keyword' => ['nullable', 'string', 'max:120'],
            'type' => ['nullable', 'string', 'max:80'],
            'pageToken' => ['nullable', 'string', 'max:4096'],
        ];
    }

    /**
     * @return array{lat: float, lng: float}
     */
    public function location(): array
    {
        return [
            'lat' => (float) $this->input('location.lat'),
            'lng' => (float) $this->input('location.lng'),
        ];
    }

    public function radius(): ?int
    {
        if (!$this->filled('radius')) {
            return null;
        }

        return (int) $this->input('radius');
    }

    public function keyword(): ?string
    {
        $value = trim((string) $this->input('keyword', ''));

        return $value !== '' ? $value : null;
    }

    public function placeType(): ?string
    {
        $value = trim((string) $this->input('type', ''));

        return $value !== '' ? $value : null;
    }

    public function pageToken(): ?string
    {
        $value = trim((string) $this->input('pageToken', ''));

        return $value !== '' ? $value : null;
    }
}
