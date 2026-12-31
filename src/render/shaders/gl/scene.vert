#version 140
in vec3 aPosition;
in vec3 aNormal;
in vec2 aUv;
in vec3 aColor;
uniform mat4 uViewProjection;
uniform mat4 uModel;
uniform mat3 uNormalMatrix;
out vec3 vNormal;
out vec3 vWorldPosition;
out vec2 vUv;
out vec3 vColor;
void main() {
    vec4 world=uModel*vec4(aPosition,1.0);
    vWorldPosition=world.xyz;
    vNormal=normalize(uNormalMatrix*aNormal);
    vUv=aUv;
    vColor=aColor;
    gl_Position=uViewProjection*world;
}
