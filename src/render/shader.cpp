#include "render/shader.hpp"

#include <fstream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

namespace racing::render {
namespace {
[[nodiscard]] std::string readFile(const std::string& path) {
    std::ifstream file(path,std::ios::binary);
    if(!file)throw std::runtime_error("Unable to open shader file: "+path);
    std::ostringstream stream;stream<<file.rdbuf();return stream.str();
}
[[nodiscard]] GLuint compile(GLenum type,const std::string& source) {
    const GLuint shader=glCreateShader(type);
    const char* text=source.c_str();
    glShaderSource(shader,1,&text,nullptr);
    glCompileShader(shader);
    GLint success=GL_FALSE;glGetShaderiv(shader,GL_COMPILE_STATUS,&success);
    if(success!=GL_TRUE) {
        GLint length=0;glGetShaderiv(shader,GL_INFO_LOG_LENGTH,&length);
        std::vector<char> log(static_cast<std::size_t>(length>1?length:1));
        glGetShaderInfoLog(shader,length,nullptr,log.data());
        glDeleteShader(shader);
        throw std::runtime_error("GLSL compile failed: "+std::string(log.data()));
    }
    return shader;
}
}
ShaderProgram::~ShaderProgram(){if(program_!=0)glDeleteProgram(program_);}
void ShaderProgram::load(const std::string& vertexPath,const std::string& fragmentPath) {
    const GLuint vertex=compile(GL_VERTEX_SHADER,readFile(vertexPath));
    GLuint fragment=0;
    try{fragment=compile(GL_FRAGMENT_SHADER,readFile(fragmentPath));}
    catch(...){glDeleteShader(vertex);throw;}
    const GLuint program=glCreateProgram();
    glAttachShader(program,vertex);glAttachShader(program,fragment);
    // GLSL 1.40 (OpenGL 3.1) does not support layout(location=...) on
    // vertex inputs or fragment outputs. Bind the interface before linking.
    glBindAttribLocation(program,0,"aPosition");
    glBindAttribLocation(program,1,"aNormal");
    glBindAttribLocation(program,2,"aUv");
    glBindAttribLocation(program,3,"aColor");
    glBindFragDataLocation(program,0,"FragColor");
    glLinkProgram(program);
    glDeleteShader(vertex);glDeleteShader(fragment);
    GLint success=GL_FALSE;glGetProgramiv(program,GL_LINK_STATUS,&success);
    if(success!=GL_TRUE) {
        GLint length=0;glGetProgramiv(program,GL_INFO_LOG_LENGTH,&length);
        std::vector<char> log(static_cast<std::size_t>(length>1?length:1));
        glGetProgramInfoLog(program,length,nullptr,log.data());
        glDeleteProgram(program);
        throw std::runtime_error("GLSL link failed: "+std::string(log.data()));
    }
    if(program_!=0)glDeleteProgram(program_);
    program_=program;
}
void ShaderProgram::use()const{glUseProgram(program_);}
GLint ShaderProgram::uniform(const char* name)const{return glGetUniformLocation(program_,name);}
} // namespace racing::render
