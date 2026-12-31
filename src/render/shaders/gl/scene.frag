#version 140
in vec3 vNormal;
in vec2 vUv;
in vec3 vColor;
uniform vec3 uLightDirection;
uniform sampler2D uNoiseTexture;
uniform int uSurfaceKind;
out vec4 FragColor;
void main() {
    if(uSurfaceKind==4) {
        FragColor=vec4(vColor,0.52);
        return;
    }
    if(uSurfaceKind==3) {
        FragColor=vec4(vColor,1.0);
        return;
    }
    // Keep the minimum-tier fragment path deliberately inexpensive:
    // one tiled texture fetch and smoothstep lane masks (no exp/pow).
    float grain=texture(uNoiseTexture,vUv).r;
    float detail=0.94+grain*0.10;
    if(uSurfaceKind==1) {
        float leftLane=1.0-smoothstep(0.034,0.055,abs(vUv.x-0.29));
        float rightLane=1.0-smoothstep(0.034,0.055,abs(vUv.x-0.71));
        detail*=1.0-0.12*max(leftLane,rightLane);
    }
    vec3 normal=normalize(vNormal);
    float diffuse=max(dot(normal,normalize(-uLightDirection)),0.0);
    float lighting=0.58+0.42*diffuse;
    FragColor=vec4(vColor*detail*lighting,1.0);
}
