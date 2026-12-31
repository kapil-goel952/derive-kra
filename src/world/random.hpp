#pragma once

#include <algorithm>
#include <cstdint>
#include <stdexcept>
#include <vector>

namespace racing::world {

class SeededRandom {
public:
    explicit SeededRandom(std::uint32_t seed) noexcept : state_(seed) {}

    [[nodiscard]] double next() noexcept;
    [[nodiscard]] int integer(int minimumInclusive, int maximumInclusive) noexcept;

    template <typename T, typename WeightFn>
    [[nodiscard]] const T& pickWeighted(const std::vector<T>& values, WeightFn getWeight) {
        if (values.empty()) {
            throw std::invalid_argument("Cannot select from an empty weighted collection.");
        }

        double totalWeight = 0.0;
        for (const auto& value : values) {
            totalWeight += std::max(0.0, getWeight(value));
        }

        if (totalWeight <= 0.0) {
            return values.front();
        }

        double roll = next() * totalWeight;
        for (const auto& value : values) {
            roll -= std::max(0.0, getWeight(value));
            if (roll <= 0.0) {
                return value;
            }
        }
        return values.back();
    }

private:
    std::uint32_t state_{};
};

[[nodiscard]] std::uint32_t deriveSeed(std::uint32_t seed, std::uint32_t salt) noexcept;

} // namespace racing::world
