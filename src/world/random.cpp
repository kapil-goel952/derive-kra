#include "world/random.hpp"

namespace racing::world {

double SeededRandom::next() noexcept {
    state_ += 0x6d2b79f5U;
    std::uint32_t value = state_;
    value = (value ^ (value >> 15U)) * (value | 1U);
    value ^= value + ((value ^ (value >> 7U)) * (value | 61U));
    return static_cast<double>(value ^ (value >> 14U)) / 4294967296.0;
}

int SeededRandom::integer(int minimum, int maximum) noexcept {
    if (minimum > maximum) {
        std::swap(minimum, maximum);
    }
    const auto count = static_cast<double>(maximum - minimum + 1);
    return minimum + static_cast<int>(next() * count);
}

std::uint32_t deriveSeed(std::uint32_t seed, std::uint32_t salt) noexcept {
    std::uint32_t value = seed ^ salt;
    value = (value ^ (value >> 16U)) * 0x7feb352dU;
    value = (value ^ (value >> 15U)) * 0x846ca68bU;
    return value ^ (value >> 16U);
}

} // namespace racing::world
