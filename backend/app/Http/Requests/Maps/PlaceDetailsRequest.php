<?php

namespace App\Http\Requests\Maps;

use App\Http\Requests\ApiFormRequest;

class PlaceDetailsRequest extends ApiFormRequest
{
    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'placeId' => ['required', 'string', 'max:190'],
            'fields' => ['nullable', 'array', 'max:20'],
            'fields.*' => ['string', 'max:80'],
        ];
    }

    public function placeId(): string
    {
        return (string) $this->input('placeId');
    }

    /**
     * @return array<int, string>
     */
    public function fields(): array
    {
        $fields = $this->input('fields', []);
        if (!is_array($fields)) {
            return [];
        }

        return array_values(array_filter(array_map(
            static fn (mixed $value): string => trim((string) $value),
            $fields
        ), static fn (string $value): bool => $value !== ''));
    }
}
