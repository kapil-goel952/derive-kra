#pragma once

#include "render/gl_api.hpp"
#include "world/types.hpp"

#include <cstddef>
#include <vector>

namespace racing::render {
class GpuMesh {
public:
    GpuMesh()=default;
    ~GpuMesh();
    GpuMesh(const GpuMesh&)=delete;
    GpuMesh& operator=(const GpuMesh&)=delete;
    GpuMesh(GpuMesh&& other) noexcept;
    GpuMesh& operator=(GpuMesh&& other) noexcept;
    void upload(const std::vector<world::SurfaceVertex>& vertices,const std::vector<std::uint32_t>& indices,GLenum usage=GL_STATIC_DRAW);
    void updateVertices(const std::vector<world::SurfaceVertex>& vertices);
    void draw() const;
    void draw(GLsizei indexCount) const;
    void reset() noexcept;
private:
    GLuint vao_{};
    GLuint vertexBuffer_{};
    GLuint indexBuffer_{};
    GLsizei indexCount_{};
    std::size_t vertexBufferBytes_{};
};
} // namespace racing::render
