#version 450 core
in vec3 vWorldPosition;
in vec3 vNormal;
in vec2 vUv;
in vec3 vColor;
uniform vec3 uLightDirection;
uniform sampler2D uNoiseTexture;
uniform int uSurfaceKind;
out vec4 FragColor;

void main() {
    float grain=texture(uNoiseTexture,vUv*vec2(1.0,1.0)).r;
    float broad=texture(uNoiseTexture,vUv*0.19).r;
    float detail=0.91+grain*0.13+broad*0.06;
    if(uSurfaceKind==1) {
        float leftLane=exp(-pow((vUv.x-0.29)/0.042,2.0));
        float rightLane=exp(-pow((vUv.x-0.71)/0.042,2.0));
        detail*=1.0-0.12*max(leftLane,rightLane);
    }
    vec3 normal=normalize(vNormal);
    float diffuse=max(dot(normal,normalize(-uLightDirection)),0.0);
    float lighting=0.58+0.42*diffuse;
    vec3 albedo=vColor*detail*lighting;
    FragColor=vec4(albedo,1.0);
}
