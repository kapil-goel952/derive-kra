#include "render/mesh.hpp"

#include <algorithm>
#include <cstddef>
#include <utility>

namespace racing::render {
GpuMesh::~GpuMesh(){reset();}
GpuMesh::GpuMesh(GpuMesh&& other) noexcept
    :vao_(std::exchange(other.vao_,0)),
     vertexBuffer_(std::exchange(other.vertexBuffer_,0)),
     indexBuffer_(std::exchange(other.indexBuffer_,0)),
     indexCount_(std::exchange(other.indexCount_,0)),
     vertexBufferBytes_(std::exchange(other.vertexBufferBytes_,0)) {}
GpuMesh& GpuMesh::operator=(GpuMesh&& other) noexcept {
    if(this!=&other) {
        reset();
        vao_=std::exchange(other.vao_,0);
        vertexBuffer_=std::exchange(other.vertexBuffer_,0);
        indexBuffer_=std::exchange(other.indexBuffer_,0);
        indexCount_=std::exchange(other.indexCount_,0);
        vertexBufferBytes_=std::exchange(other.vertexBufferBytes_,0);
    }
    return *this;
}
void GpuMesh::reset() noexcept {
    if(indexBuffer_!=0)glDeleteBuffers(1,&indexBuffer_);
    if(vertexBuffer_!=0)glDeleteBuffers(1,&vertexBuffer_);
    if(vao_!=0)glDeleteVertexArrays(1,&vao_);
    vao_=0;vertexBuffer_=0;indexBuffer_=0;indexCount_=0;vertexBufferBytes_=0;
}
void GpuMesh::upload(const std::vector<world::SurfaceVertex>& vertices,const std::vector<std::uint32_t>& indices,GLenum usage) {
    if(vao_==0)glGenVertexArrays(1,&vao_);
    if(vertexBuffer_==0)glGenBuffers(1,&vertexBuffer_);
    if(indexBuffer_==0)glGenBuffers(1,&indexBuffer_);
    indexCount_=static_cast<GLsizei>(indices.size());
    vertexBufferBytes_=vertices.size()*sizeof(world::SurfaceVertex);
    glBindVertexArray(vao_);
    glBindBuffer(GL_ARRAY_BUFFER,vertexBuffer_);
    glBufferData(GL_ARRAY_BUFFER,static_cast<GLsizeiptr>(vertices.size()*sizeof(world::SurfaceVertex)),
        vertices.empty()?nullptr:vertices.data(),usage);
    glBindBuffer(GL_ELEMENT_ARRAY_BUFFER,indexBuffer_);
    glBufferData(GL_ELEMENT_ARRAY_BUFFER,static_cast<GLsizeiptr>(indices.size()*sizeof(std::uint32_t)),
        indices.empty()?nullptr:indices.data(),usage);
    glEnableVertexAttribArray(0);
    glVertexAttribPointer(0,3,GL_FLOAT,GL_FALSE,sizeof(world::SurfaceVertex),
        reinterpret_cast<const void*>(offsetof(world::SurfaceVertex,position)));
    glEnableVertexAttribArray(1);
    glVertexAttribPointer(1,3,GL_FLOAT,GL_FALSE,sizeof(world::SurfaceVertex),
        reinterpret_cast<const void*>(offsetof(world::SurfaceVertex,normal)));
    glEnableVertexAttribArray(2);
    glVertexAttribPointer(2,2,GL_FLOAT,GL_FALSE,sizeof(world::SurfaceVertex),
        reinterpret_cast<const void*>(offsetof(world::SurfaceVertex,uv)));
    glEnableVertexAttribArray(3);
    glVertexAttribPointer(3,3,GL_FLOAT,GL_FALSE,sizeof(world::SurfaceVertex),
        reinterpret_cast<const void*>(offsetof(world::SurfaceVertex,color)));
    glBindVertexArray(0);
}
void GpuMesh::updateVertices(const std::vector<world::SurfaceVertex>& vertices) {
    if(vao_==0||vertexBuffer_==0||vertices.empty()||
       vertices.size()*sizeof(world::SurfaceVertex)>vertexBufferBytes_)return;
    glBindBuffer(GL_ARRAY_BUFFER,vertexBuffer_);
    glBufferSubData(GL_ARRAY_BUFFER,0,
        static_cast<GLsizeiptr>(vertices.size()*sizeof(world::SurfaceVertex)),vertices.data());
    glBindBuffer(GL_ARRAY_BUFFER,0);
}
void GpuMesh::draw() const { draw(indexCount_); }
void GpuMesh::draw(GLsizei indexCount) const {
    const GLsizei count=std::min(indexCount,indexCount_);
    if(vao_==0||count<=0)return;
    glBindVertexArray(vao_);
    glDrawElements(GL_TRIANGLES,count,GL_UNSIGNED_INT,nullptr);
    glBindVertexArray(0);
}
} // namespace racing::render
