#pragma once

#include "render/gl_api.hpp"

#include <string>

namespace racing::render {
class ShaderProgram {
public:
    ShaderProgram()=default;
    ~ShaderProgram();
    ShaderProgram(const ShaderProgram&)=delete;
    ShaderProgram& operator=(const ShaderProgram&)=delete;
    void load(const std::string& vertexPath,const std::string& fragmentPath);
    void use() const;
    [[nodiscard]] GLint uniform(const char* name) const;
    [[nodiscard]] GLuint id() const noexcept{return program_;}
private:
    GLuint program_{};
};
} // namespace racing::render
